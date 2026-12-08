import { chromium } from 'playwright';
import http from 'node:http';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { parseCliArgs, resolvePrivatePaths } from './paths.mjs';

const cli = parseCliArgs();
if (cli.help) {
  console.log('Usage: node tools/private-play/verify_ui.mjs [--bundle-dir <dir>] [--screenshots-dir <dir>] [--private-root <dir>] [--launch-only | --route-only] [--require-geography] [--hub delhi|kolkata|mumbai] [--difficulty easy|realism] [--starter diesel|electric] [--reduced-motion] [--checklist-service 1]');
  process.exit(0);
}
const launchOnly=cli['launch-only']==='1';
const routeOnly=cli['route-only']==='1';
const requireGeo=cli['require-geography']==='1';
const hub=({
  delhi:{button:'New Delhi',id:'s-ndls',label:'New Delhi',coordinates:[77.2197,28.6419]},
  kolkata:{button:/Kolkata/,id:'s-hwh',label:'Howrah Junction',coordinates:[88.3426,22.5839]},
  mumbai:{button:/Mumbai/,id:'s-csmt',label:'Mumbai CSMT',coordinates:[72.8347,18.9398]},
})[cli.hub||'delhi'];
const difficulty=cli.difficulty||'easy';
const starter=cli.starter||'diesel';
assert.ok(hub&&['easy','realism'].includes(difficulty)&&['diesel','electric'].includes(starter),'Invalid launch matrix argument');
const expectedTrain=starter==='electric'?'COPPER SKYLARK':'RIVER FINCH';
const { bundleDir: distDir, screenshotsDir: outDir } = resolvePrivatePaths(cli);
mkdirSync(outDir, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
};

// Gate the two startup responses in the local server, not in Playwright's
// request router. Removing an in-flight route can race its deferred continue.
function responseGate() {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  return { wait, release };
}
const scripts = responseGate();
const artManifest = responseGate();

const server = http.createServer(async (req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath.endsWith('.js')) await scripts.wait;
  if (urlPath === '/private-art-manifest.json') await artManifest.wait;
  if (res.destroyed) return;
  let filePath = resolve(distDir, urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, ''));
  if (!filePath.startsWith(distDir)) {
    res.writeHead(403).end();
    return;
  }
  try {
    if (statSync(filePath).isDirectory()) filePath = resolve(filePath, 'index.html');
    const buf = readFileSync(filePath);
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
    res.end(buf);
  } catch {
    res.writeHead(404).end();
  }
});

await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
const { port } = server.address();
const origin = `http://127.0.0.1:${port}/`;

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile:true, hasTouch:true, reducedMotion:cli['reduced-motion']?'reduce':'no-preference' });
const page = await context.newPage();
const pageErrors = [];
const externalRequests = [];

page.on('pageerror', e => pageErrors.push(String(e)));
page.on('request', req => {
  const u = new URL(req.url());
  if ((u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== `http://127.0.0.1:${port}`) {
    externalRequests.push(req.url());
  }
});

const expectOne=async(a,b)=>{await a.or(b).first().waitFor({timeout:90000});};
const assertNoOverflow = async label => {
  const ok = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  assert.equal(ok, true, `Horizontal overflow at ${label}`);
};

try {
  // UI-01: verify the studio wordmark can paint before any game script executes.
  try {
    await page.goto(origin, { waitUntil: 'commit' });
    const intro = page.locator('#studio-intro');
    await intro.waitFor({ state: 'visible' });
    await intro.locator('.studio-mark').evaluate(img => img.decode());
    assert.equal(await intro.locator('.studio-mark').evaluate(img => img.naturalWidth), 500);
    assert.equal(await intro.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(0, 0, 0)');
    assert.equal(await page.locator('#root').evaluate(el => el.inert), true);
    // document.fonts.ready can wait for the blocked module script. Capture
    // from Chromium after the expected image decodes, without waiting for it.
    const cdp = await context.newCDPSession(page);
    try {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(`${outDir}/00_studio_intro_390.png`, Buffer.from(data, 'base64'));
    } finally {
      await cdp.detach();
    }
  } finally {
    scripts.release();
  }
  const labs=page.locator('#studio-intro[data-animate] .studio-labs');
  await labs.waitFor({state:'attached'});
  assert.equal(await labs.evaluate(el=>getComputedStyle(el).animationName),cli['reduced-motion']?'none':'studio-labs-in');
  await page.locator('#studio-intro').waitFor({ state: 'detached', timeout: 30000 });
  // Hold an actual required resource only in QA to capture the loader before completion.
  try {
    await page.locator('#game-loader').waitFor({ state: 'visible', timeout: 30000 });
    await page.locator('#game-loader .loading-scene').evaluate(img => img.decode());
    await page.locator('#game-loader .loading-emblem').evaluate(img => img.decode());
    assert.equal(await page.locator('#game-loader .loading-scene').evaluate(img => img.naturalWidth), 600);
    assert.equal(await page.locator('#game-loader .loading-emblem').evaluate(img => img.naturalWidth), 192);
    assert.equal(await page.locator('#root').evaluate(el => el.inert), true);
    assert.ok(Number(await page.locator('#loading-progress').getAttribute('aria-valuenow')) < 100);
    await page.screenshot({ path: `${outDir}/00_game_loading_390.png` });
  } finally {
    artManifest.release();
  }
  await page.locator('#game-loader').waitFor({ state: 'detached', timeout: 30000 });
  assert.equal(await page.locator('#root').evaluate(el => el.inert), false);

  // UI-03: reference form, modal, actual next step and durable creation.
  await page.getByRole('heading',{name:'CREATE COMPANY',exact:true}).waitFor({timeout:30000});
  await assertNoOverflow('company-create-390');
  const nextButton=page.getByRole('button',{name:'Select locomotive',exact:true});
  assert.equal(await nextButton.isDisabled(),true);
  const company=page.getByRole('textbox',{name:'Company name',exact:true});
  const country=page.getByRole('combobox',{name:'Country',exact:true});
  const station=page.getByRole('button',{name:'Select station',exact:true});
  const applicationChoice='railway_private_choice_v1';
  assert.equal(await company.inputValue(),'');
  assert.equal(await country.inputValue(),'');
  assert.equal(await page.getByRole('button',{name:'Easy',exact:true}).getAttribute('aria-pressed'),'false');
  assert.equal(await page.getByRole('button',{name:'Realism',exact:true}).getAttribute('aria-pressed'),'false');
  await page.getByRole('button',{name:'Suggest company name'}).click();
  const suggestion=await company.inputValue();
  assert.ok(suggestion);
  await page.getByRole('button',{name:'Suggest company name'}).click();
  assert.notEqual(await company.inputValue(),suggestion);
  await company.fill('Deccan Express Rail');
  await country.selectOption('IN');
  await station.click();
  const stations=page.getByRole('dialog',{name:'Select station'});
  await stations.waitFor();
  assert.equal(await stations.getByRole('button').count(),3);
  assert.equal(await stations.getByRole('button',{name:/Chennai/}).count(),0);
  assert.ok((await stations.getByText('Chennai').innerText()).includes('Not available yet'));
  await page.screenshot({path:`${outDir}/01_station_modal_390.png`});
  await stations.getByRole('button',{name:hub.button}).click();
  const generateStation=page.getByRole('button',{name:'Suggest available station'});
  await generateStation.click();
  const firstReplacement=await page.locator('.rc-station-row button').first().innerText();
  await generateStation.click();
  assert.notEqual(await page.locator('.rc-station-row button').first().innerText(),firstReplacement);
  await page.locator('.rc-station-row button').first().click();
  await stations.getByRole('button',{name:hub.button}).click();
  const easy=page.getByRole('button',{name:'Easy',exact:true});
  const realism=page.getByRole('button',{name:'Realism',exact:true});
  await easy.click();await realism.click();
  assert.equal(await realism.getAttribute('aria-pressed'),'true');
  assert.equal(await easy.getAttribute('aria-pressed'),'false');
  if(difficulty==='easy')await easy.click();
  await page.getByRole('button',{name:'Difficulty information'}).click();
  await page.getByText(/₹10,00,000 in spendable cash/).waitFor();
  await page.getByRole('button',{name:'Difficulty information'}).click();
  assert.equal(await nextButton.isEnabled(),true);
  await page.screenshot({path:`${outDir}/01_onboarding_390.png`});
  await nextButton.click();
  const loco=page.getByRole('main',{name:'Select locomotive',exact:true});
  await loco.waitFor();
  await loco.getByRole('heading',{name:'RIVER FINCH',exact:true}).waitFor();
  assert.equal(await loco.getByRole('button',{name:'Previous locomotive'}).isDisabled(),true);
  await loco.locator('img').evaluate(img=>img.decode());
  assert.equal(await loco.locator('img').evaluate(img=>img.naturalWidth),720);
  await assertNoOverflow('starter-diesel-390');
  await page.screenshot({path:`${outDir}/01_starter_diesel_390.png`});
  await loco.getByRole('button',{name:'Next locomotive'}).click();
  await loco.getByRole('heading',{name:'COPPER SKYLARK',exact:true}).waitFor();
  assert.equal(await loco.getByRole('button',{name:'Next locomotive'}).isDisabled(),true);
  await loco.locator('img').evaluate(img=>img.decode());
  assert.equal(await loco.locator('img').evaluate(img=>img.naturalWidth),720);
  await assertNoOverflow('starter-electric-390');
  await page.screenshot({path:`${outDir}/01_starter_electric_390.png`});
  await loco.getByRole('button',{name:'Back to company setup'}).click();
  assert.equal(await page.getByRole('textbox',{name:'Company name',exact:true}).inputValue(),'Deccan Express Rail');
  assert.equal(await country.inputValue(),'IN');
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),applicationChoice),null);
  await nextButton.click();
  await loco.getByRole('heading',{name:'RIVER FINCH',exact:true}).waitFor();
  assert.match(await loco.getByRole('definition').first().innerText(),/^110 kph$/);
  if(starter==='electric') {
    await loco.getByRole('button',{name:'Next locomotive'}).click();
    await loco.getByRole('heading',{name:expectedTrain,exact:true}).waitFor();
    assert.match(await loco.getByRole('definition').first().innerText(),/^125 kph$/);
  }
  await loco.getByRole('button',{name:'Select locomotive',exact:true}).click();
  const game=page.getByRole('main',{name:'Railway CEO gameplay'});
  await game.waitFor({timeout:30000});
  await assertNoOverflow('gameplay-390');
  const starterMarker=game.getByTestId('ui05-marker-trn-01');
  await starterMarker.waitFor();
  await game.getByText('Welcome to Railway CEO',{exact:true}).waitFor();
  if(requireGeo){await game.locator('[data-geographic-backdrop=ready]').waitFor({state:'attached'});assert.ok(await game.locator('[data-geographic-tile]').count()>0);}
  assert.equal(await game.getByRole('complementary',{name:'Train list'}).count(),0);
  assert.equal(await game.locator('[data-destination-station]').count(),0,'Idle map must not draw station dots');
  const savedRaw=await page.evaluate(key=>localStorage.getItem(key),applicationChoice);
  const saved=JSON.parse(savedRaw);
  assert.deepEqual([saved.companyName,saved.country,saved.baseStationId,saved.difficulty,saved.starterModelId],
    ['Deccan Express Rail','IN',hub.id,difficulty,starter==='electric'?'rc-ep-01':'rc-dp-01']);
  if(cli['checklist-service']){
    assert.equal(saved.economyStart,'starter-v2');
    assert.equal(await game.locator('.rc-hud-value strong').first().textContent(),'₹10,00,000.00');
  }
  const markerAtBase=await starterMarker.evaluate(el=>({x:Number(el.getAttribute('data-x')),y:Number(el.getAttribute('data-y'))}));
  const [lon,lat]=hub.coordinates;
  const baseAt={x:(lon-80)*100,y:(24-lat)*100};
  assert.ok(Math.hypot(markerAtBase.x-baseAt.x,markerAtBase.y-baseAt.y)<0.001,'Starter marker must be at the persisted base');
  assert.equal(await game.getByRole('button',{name:'Find on map',exact:true}).count(),0,'Map does not require search');
  assert.equal(await game.getByRole('searchbox').count(),0,'No station or train-number input');
  assert.equal(await game.locator('[data-atlas-scale-metres]').count(),0,'No scale overlay');
  const energyQA=cli['energy-live']==='1';
  const energyBefore=cli['energy-before']==='1';
  const ring=(u)=>game.locator('.rc-ring[data-unit="'+u+'"]');
  const quantity=async(u)=>BigInt(await ring(u).getAttribute('data-quantity'));
  const activeUnit=starter==='electric'?'Wh':'mL',idleUnit=activeUnit==='Wh'?'mL':'Wh';
  let startDraw,otherDraw,settledDraw;
  if(energyQA||energyBefore){
    for(const [u,label,title,unit,add] of [['mL','Fuel','FUEL','L',50],['Wh','Electricity','SPOT MARKET','kWh',250]]){
      await game.getByRole('button',{name:new RegExp('^'+label+' inventory')}).tap();
      const market=page.getByRole('dialog',{name:title});
      const meter=market.getByRole('meter',{name:'Storage utilisation'});
      await meter.waitFor();
      await page.screenshot({path:`${outDir}/energy_${u}_${energyBefore?'before':'after'}.png`});
      if(energyQA){
        assert.match(await meter.getAttribute('aria-valuetext'),new RegExp(' of 30,000 '+unit+'$'));
        const input=market.getByLabel('Purchase quantity in '+unit,{exact:true});
        await input.fill('30001');
        assert.equal(await market.getByRole('button',{name:'REVIEW PURCHASE'}).isEnabled(),false);
        await input.fill('0');
        await market.getByRole('button',{name:'Set maximum purchasable quantity'}).tap();
        assert.ok(Number(await input.inputValue())<=18000);
        await input.fill('0');
        await market.getByRole('button',{name:'+'+add+' '+unit,exact:true}).tap();
        assert.equal(await input.inputValue(),String(add));
        const old=await quantity(u);
        await market.getByRole('button',{name:'REVIEW PURCHASE'}).tap();
        await market.getByText('Exact debit').waitFor();
        const debit=await market.getByText('Exact debit').locator('..').locator('dd').textContent();
        const estimated=await market.getByText('Total estimate',{exact:true}).locator('..').locator('dd').textContent();
        assert.ok(debit!=='₹0.00');
        assert.equal(debit,estimated);
        await market.getByRole('button',{name:'CONFIRM TRANSACTION',exact:true}).tap();
        await market.getByText('Saved: Purchase '+add+' '+unit,{exact:true}).waitFor();
        await page.waitForFunction(([unit,target])=>document.querySelector('.rc-ring[data-unit="'+unit+'"]').dataset.quantity===target,[u,String(old+BigInt(add)*1000n)]);
        console.log('REFILL',JSON.stringify({u,add,debit,stock:String(await quantity(u))}));
      }
      await market.getByRole('button',{name:'Close '+title.toLowerCase(),exact:true}).tap();
    }
    if(energyBefore){ assert.deepEqual(pageErrors,[]); console.log('BASELINE_ENERGY_SCREENSHOTS PASS'); }
    if(energyQA){startDraw=await quantity(activeUnit);otherDraw=await quantity(idleUnit);}
  }
  if(!energyBefore){
  if(cli['gameplay-panels']){
    const field=game.locator('.rc-map-plane > svg');
    const full=Number((await field.getAttribute('viewBox')).split(' ')[2]);
    await game.getByRole('button',{name:'Zoom in',exact:true}).tap();
    await page.waitForFunction(width=>Number(document.querySelector('.rc-map-plane > svg').getAttribute('viewBox').split(' ')[2])<width*.8,full);
    const before=Number((await field.getAttribute('viewBox')).split(' ')[2]);
    await game.getByRole('button',{name:'Fit India'}).tap();
    const vb=(await field.getAttribute('viewBox')).split(' ').map(Number);
    assert.ok(vb[2]>before*1.2&&vb[0]<=-1350&&vb[0]+vb[2]>=1900&&vb[1]<=-1400&&vb[1]+vb[3]>=1800,'Physical framing must fit the full India extent');
    await game.locator('[data-geographic-backdrop=ready]').waitFor({state:'attached'});
    await page.screenshot({path:`${outDir}/11_india_fit.png`});
    await game.getByRole('button',{name:'Map layers'}).tap();
    const layers=game.getByRole('region',{name:'Map layers'});
    await layers.waitFor();
    assert.equal(await layers.locator('[aria-disabled=true]').count(),2);
    const trainOverlay=layers.getByRole('switch',{name:'Train markers'});
    await trainOverlay.tap();assert.equal(await trainOverlay.getAttribute('aria-checked'),'false');await trainOverlay.tap();
    await page.screenshot({path:`${outDir}/12_layers.png`});
    await layers.getByRole('button',{name:'Close map layers'}).tap();
    await page.reload();
    await game.waitFor();
    await starterMarker.waitFor();
    await game.getByRole('button',{name:'Game settings'}).tap();
    const settings=page.getByRole('dialog',{name:'SETTINGS'});
    const battery=settings.getByRole('switch',{name:'Battery saving mode'});
    await battery.tap();assert.equal(await battery.getAttribute('aria-checked'),'true');
    await page.screenshot({path:`${outDir}/13_settings.png`});
    await settings.getByRole('button',{name:'Board',exact:true}).tap();
    const board=page.getByRole('dialog',{name:'BOARD'});
    await board.getByRole('link',{name:/FinCoPilot/}).waitFor();
    await board.getByText('Dragon Arena',{exact:true}).waitFor();
    assert.equal(await board.getByText(/Discord/).count(),0);
    await board.getByRole('button',{name:'FAQ',exact:true}).tap();
    await page.getByRole('dialog',{name:'FAQ'}).getByText('Will logging out delete my railway?').tap();
    await page.getByRole('button',{name:'Settings',exact:true}).tap();
    await settings.getByRole('button',{name:'Logout',exact:true}).tap();
    await settings.getByRole('button',{name:'Confirm logout',exact:true}).tap();
    await page.getByRole('button',{name:'Resume saved company'}).tap();
    await game.waitFor();
    await game.getByRole('button',{name:'Game settings'}).tap();
    assert.equal(await battery.getAttribute('aria-checked'),'true');
    await battery.tap();
    await settings.getByRole('button',{name:'Close settings'}).tap();
    for(const [aria,title,unit,shot] of [[/^Fuel inventory/,'FUEL','L','fuel'],[/^Electricity inventory/,'SPOT MARKET','kWh','spot']]){
      await game.getByRole('button',{name:aria}).tap();
      const market=page.getByRole('dialog',{name:title});
      const input=market.getByLabel('Purchase quantity in '+unit,{exact:true});
      await market.locator(".rc-overlay-shell").evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
      await input.waitFor();
      const slider=market.getByRole('slider',{name:'Drag to set purchase amount'});
      if(cli['checklist-service']){
        const gauge=market.getByRole('meter',{name:'Storage utilisation'});
        const durable=await gauge.getAttribute('aria-valuenow');
        await slider.scrollIntoViewIfNeeded();
        const rect=await slider.boundingBox();
        const cdp=await context.newCDPSession(page);
        try{
          const y=Math.floor(rect.y+rect.height/2),x=Math.floor(rect.x+6);
          await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
          for(const t of [.21,.36,.63])await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:Math.floor(rect.x+rect.width*t),y}]});
          await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        }finally{await cdp.detach();}
        assert.equal(await gauge.getAttribute('aria-valuenow'),durable);
        assert.ok(await gauge.evaluate(el=>Number(el.style.getPropertyValue('--energy-preview'))>Number(el.style.getPropertyValue('--energy-actual'))));
        assert.ok(await market.locator('.rc-energy-range').evaluate(el=>Number(el.style.getPropertyValue('--energy-selection')))>0);
      }else await slider.press('ArrowRight');
      assert.notEqual(await input.inputValue(),'0');
      await input.fill('1');
      const scroll=market.getByLabel(title+' content',{exact:true});
      assert.ok(await scroll.evaluate(el=>el.scrollHeight>el.clientHeight));
      await scroll.evaluate(el=>el.scrollTo(0,0));
      await page.screenshot({path:`${outDir}/14_${shot}_top.png`});
      await market.getByRole('button',{name:'REVIEW PURCHASE'}).tap();
      await market.getByText('Exact debit').waitFor();
      await market.getByRole('button',{name:'CONFIRM TRANSACTION',exact:true}).tap();
      await market.getByText('Saved: Purchase 1 '+unit,{exact:true}).waitFor();
      await market.getByRole('region',{name:'Energy price history'}).scrollIntoViewIfNeeded();
      await market.getByRole('img',{name:/saved price history/}).waitFor();
      await page.screenshot({path:`${outDir}/14_${shot}_history.png`});
      await market.getByRole('button',{name:'Close '+title.toLowerCase()}).tap();
    }
  }
  await page.screenshot({path:`${outDir}/02_first_map_390.png`});
  await page.setViewportSize({width:320,height:640});
  await assertNoOverflow('first-map-320');
  await starterMarker.waitFor({state:'visible'});
  await page.screenshot({path:`${outDir}/02_first_map_320.png`});
  await page.setViewportSize({width:390,height:844});
  await starterMarker.click();
  await game.getByRole('complementary',{name:'Train list'}).waitFor();
  await game.getByText(expectedTrain,{exact:true}).waitFor();
  await game.getByRole('button',{name:'CREATE NEW ROUTE'}).waitFor();
  if(cli['check-parking']){
    await game.getByRole('button',{name:'PARK LOCOMOTIVE',exact:true}).click();
    const release=game.getByRole('button',{name:'RELEASE FROM YARD',exact:true});
    await release.waitFor();
    await release.click();
    await game.getByRole('button',{name:'CREATE NEW ROUTE'}).waitFor();
  }
  await page.screenshot({path:`${outDir}/02_gameplay_tutorial_390.png`});
  if(!launchOnly){
  await game.getByRole('button',{name:'CREATE NEW ROUTE'}).click({timeout:90000});
  const picker=game.getByRole('region',{name:'Route selection'});
  await picker.waitFor();
  const dots=game.locator('svg g[aria-label^="Destination "]');
  assert.ok(await dots.count()>0,'At least one authenticated destination dot is required');
  assert.equal(await game.locator('[data-selected-route],[data-configured-link],[data-atlas-overview-tracks],[data-atlas-rail]').count(),0);
  await page.screenshot({path:`${outDir}/02_route_picker_390.png`});
  const preview=game.getByRole('region',{name:'Selected route',exact:true});
  const review=game.getByRole('region',{name:'Route and ticket review'});
  const showVariants=game.getByRole('region',{name:'Services to selected destination'});
  if(cli['check-route-variants']){
    const tata=game.locator('[data-destination-station="s-tata"]');
    await tata.press('Enter');
    await showVariants.waitFor();
    const routes=showVariants.locator('[data-route-template]');
    assert.equal(await routes.count(),2,'The terminal must expose exactly its two eligible services');
    assert.equal(await review.count(),0,'Station selection must not silently select a service');
    await page.screenshot({path:`${outDir}/02_route_variants_390.png`});
    await showVariants.getByRole('button',{name:'Show all destinations'}).click();
    await showVariants.waitFor({state:'detached'});
    await tata.press('Enter');
    await routes.filter({hasText:'Passengers: Howrah Junction to Kharagpur Junction'}).click();
  }else{
    if(cli['tap-destination'])await dots.first().press('Enter');
    else await picker.getByRole('button',{name:'SUGGEST ROUTE'}).click();
    const next=await Promise.race([preview.waitFor().then(()=> 'preview'),showVariants.waitFor().then(()=> 'variants')]);
    if(next==='variants')await showVariants.locator('[data-route-template]').first().click();
  }
  await preview.getByRole('button',{name:'REVIEW TICKET',exact:true}).click();
  await review.waitFor();
  await review.getByRole('heading',{name:'TICKETING',exact:true}).waitFor();
  assert.equal(await review.getByRole('button',{name:'DEPART',exact:true}).count(),0);
  const prepare=review.getByRole('button',{name:/^(PREPARE DEPARTURE|PREVIEW ROUTE LICENCE)$/});
  const baseFare=review.getByLabel('Base fare (₹) std',{exact:true});
  let custom=false;
  if(await baseFare.count()&&await baseFare.isEnabled()){
    const initial=await baseFare.inputValue();
    await baseFare.fill('20.50');
    await review.getByRole('button',{name:'AUTO SET TEMPLATE FARES'}).click();
    assert.equal(await baseFare.inputValue(),initial);
    await baseFare.fill('20.50');
    custom=true;
  }
  if(cli['require-editable-fare'])assert.ok(custom,'This scenario must exercise real fare editing');
  await page.screenshot({path:`${outDir}/02_route_tickets_390.png`});
  await prepare.click({timeout:90000});
  const licence=review.getByRole('button',{name:'CONFIRM LICENCE'});
  const depart=review.getByRole('button',{name:'DEPART',exact:true});
  await expectOne(licence,depart);
  if(await licence.isVisible()){
    assert.equal(await depart.count(),0,'A prepared licence must not dispatch');
    await licence.click();
  }
  await depart.waitFor({timeout:90000});
  await review.getByRole('region',{name:'Issued departure quote'}).waitFor();
  await page.screenshot({path:`${outDir}/03_departure_quote_390.png`});
  await depart.click({timeout:90000});
  const receipt=game.getByRole('region',{name:'Departure summary'});
  await receipt.waitFor({timeout:90000});
  await receipt.evaluate(e=>Promise.all(e.getAnimations().map(a=>a.finished.catch(()=>{}))));
  assert.equal(await game.locator('[data-selected-route],[data-destination-station]').count(),0,'Committed movement does not paint route selection geometry');
  await page.screenshot({path:`${outDir}/03_departure_390.png`});
  await game.getByRole('button',{name:'Close departure summary'}).click();
  const marker=game.getByTestId('ui05-marker-trn-01');
  const before=await marker.evaluate(el=>[el.getAttribute('data-x'),el.getAttribute('data-y')]);
  if(cli['gameplay-panels']){
    await game.getByRole('button',{name:'YARDED (0)',exact:true}).waitFor();
  }
  await game.getByRole('button',{name:/ENROUTE \(1\)/}).waitFor({timeout:30000});
  const compact=game.getByRole('button',{name:'Open A-Line train details'});
  await compact.click();
  await game.getByRole('button',{name:'Back to train list'}).waitFor();
  if(custom)await game.getByText('₹20.50',{exact:true}).waitFor();
  if(energyQA){
    const used=game.getByTestId('train-energy-used');
    await used.waitFor();
    assert.match(await used.textContent(),activeUnit==='Wh'?/ kWh$/:/ L$/);
    assert.ok(await quantity(activeUnit)<startDraw);
    assert.equal(await quantity(idleUnit),otherDraw);
    const inMotion=await quantity(activeUnit);
    await page.waitForFunction(([u,old])=>BigInt(document.querySelector('.rc-ring[data-unit="'+u+'"]').dataset.quantity)<BigInt(old),[activeUnit,String(inMotion)]);
  }
  await page.screenshot({path:`${outDir}/03_enroute_details_390.png`});
  await game.getByRole('button',{name:'Back to train list'}).click();
  await compact.waitFor();
  await page.waitForFunction(([x,y])=>{const el=document.querySelector('[data-testid="ui05-marker-trn-01"]');return !!el&&(el.getAttribute('data-x')!==x||el.getAttribute('data-y')!==y);},before,{timeout:120000});
  if(routeOnly){
    const stationTab=game.getByRole('button',{name:'STATION (1)',exact:true});
    await stationTab.waitFor({timeout:120000});await stationTab.click();
    await game.getByRole('button',{name:'Open A-Line train details'}).waitFor();
    if(energyQA){
      await compact.tap();
      await game.getByText('Used on last trip',{exact:true}).waitFor();
      const text=await game.getByTestId('train-energy-used').textContent();
      const [quantityText]=text.split(' ');
      const [whole,fraction='']=quantityText.replaceAll(',','').split('.');
      const exact=BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
      settledDraw=await quantity(activeUnit);
      assert.equal(startDraw-settledDraw,exact);
      assert.equal(await quantity(idleUnit),otherDraw);
      console.log('TRIP_DRAW',JSON.stringify({unit:activeUnit,draw:text,start:String(startDraw),end:String(settledDraw),other:String(otherDraw)}));
    }
    await page.screenshot({path:`${outDir}/03_arrived_390.png`});
  }
  const fleetClose=game.getByRole('button',{name:'Close train list'});
  if(await fleetClose.count())await fleetClose.click();
  const zoomIn=game.getByRole('button',{name:'Zoom in',exact:true}),zoomOut=game.getByRole('button',{name:'Zoom out',exact:true});
  // The active route may have already fitted to the maximum camera zoom.
  if(await zoomIn.isEnabled()){await zoomIn.click();await zoomOut.click();}else{await zoomOut.click();await zoomIn.click();}
  if(cli['checklist-service']){
    await game.getByRole('button',{name:'CHECKLIST',exact:true}).tap();
    const checklist=page.getByRole('dialog',{name:'Checklist'});
    const unfinished=checklist.getByRole('region',{name:'Unfinished tasks'});
    await unfinished.getByText('Complete 30 trips',{exact:true}).waitFor();
    const reward=checklist.getByRole('button',{name:'Claim reward: Complete your first trip'});
    await reward.tap();
    await checklist.getByText('10 progression points claimed.',{exact:true}).waitFor();
    const finished=checklist.getByRole('region',{name:'Finished tasks'});
    await finished.getByText('Complete your first trip',{exact:true}).waitFor();
    assert.equal(await reward.count(),0);
    await page.screenshot({path:`${outDir}/16_checklist_claimed.png`});
    await checklist.getByRole('button',{name:'Close checklist'}).tap();
    await page.reload();
    await game.waitFor();
    await game.getByRole('button',{name:'CHECKLIST',exact:true}).tap();
    await finished.getByText('Complete your first trip',{exact:true}).waitFor();
    assert.equal(await reward.count(),0);
    await checklist.getByRole('button',{name:'Close checklist'}).tap();
    await game.getByRole('button',{name:'SERVICE',exact:true}).tap();
    const service=page.getByRole('dialog',{name:'SERVICE'});
    await service.getByRole('heading',{name:new RegExp(expectedTrain,'i')}).waitFor();
    assert.equal(await service.getByRole('article').count(),1);
    await service.getByText('Wear',{exact:true}).waitFor();
    await page.screenshot({path:`${outDir}/17_servicing.png`});
    await service.getByRole('button',{name:'MODIFICATIONS',exact:true}).tap();
    await service.getByText('Speed',{exact:true}).waitFor();
    await service.getByText(/Wear liner:|No refit is available/).waitFor();
    await page.screenshot({path:`${outDir}/17_modifications.png`});
    await service.getByRole('button',{name:'Close service'}).tap();
  }
  if(cli['gameplay-panels']){
    await game.getByRole('button',{name:'FINANCE',exact:true}).tap();
    await page.getByRole('heading',{name:'Finance',exact:true}).waitFor();
    const tabs=page.getByRole('navigation',{name:'Financial sections'});
    await tabs.getByRole('button',{name:'Bank',exact:true}).tap();
    await page.getByRole('heading',{name:'Bank position',exact:true}).waitFor();
    await page.screenshot({path:`${outDir}/15_bank_live.png`});
    await page.getByRole('button',{name:'Back',exact:true}).tap();
  }
  await page.screenshot({path:`${outDir}/03_map_running_390.png`});
  if(!routeOnly){
  await game.getByRole('button',{name:'YARD',exact:true}).click();
  // 3. Operations: Fleet, Yard expand, Catalogue buy 2nd train (with 3D WebP!), Receipts
  await page.getByRole('heading', { name: 'Operations control' }).waitFor();
  await page.getByRole('navigation').getByRole('button', { name: 'Yard', exact: true }).click();
  const hubYard=page.locator('.rf-yard-summary').filter({hasText:'yard-'+hub.id.slice(2)+'-main'});
  await hubYard.locator('summary').first().click();
  await page.getByRole('button', { name: new RegExp('^Expand yard-'+hub.id.slice(2)+'-main') }).click();
  await page.getByRole('heading', { name: /Confirm Expand/ }).waitFor();
  await page.screenshot({ path: `${outDir}/03b_pre_confirm.png`, fullPage: true });
  await page.getByRole('button', { name: 'Confirm commit', exact: true }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${outDir}/03c_after_confirm.png`, fullPage: true });
  {
    const alertText = await page.getByRole('alert').allInnerTexts();
    if (alertText.length) console.log('ALERTS after commit:', alertText);
  }
  await page.getByRole('status').filter({ hasText: /Committed:/ }).waitFor({ timeout: 20000 });

  await page.getByRole('navigation').getByRole('button', { name: 'Catalogue', exact: true }).click();
  await page.locator('.rf-order-row').nth(1).click();
  await page.waitForTimeout(500);
  const catImgOk = await page.locator('img[alt*="approved model artwork"]').first().evaluate(img => img.complete && img.naturalWidth > 0);
  assert.equal(catImgOk, true, 'Catalogue model WebP failed to load');
  await page.screenshot({ path: `${outDir}/04_catalog_buy_390.png`, fullPage: true });
  await page.getByRole('button', { name: /Purchase / }).first().click();
  await page.getByRole('heading', { name: /Confirm Purchase/ }).waitFor();
  await page.screenshot({ path: `${outDir}/03b_pre_confirm.png`, fullPage: true });
  await page.getByRole('button', { name: 'Confirm commit', exact: true }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${outDir}/03c_after_confirm.png`, fullPage: true });
  {
    const alertText = await page.getByRole('alert').allInnerTexts();
    if (alertText.length) console.log('ALERTS after commit:', alertText);
  }
  await page.getByRole('status').filter({ hasText: /Committed:/ }).waitFor({ timeout: 20000 });

  await page.getByRole('navigation', {name:'Order sections'}).getByRole('button',{name:'Order history',exact:true}).click();
  const history = page.getByRole('region',{name:'Order history',exact:true});
  await history.getByText(/Purchased · /).waitFor();
  await history.locator('li summary').first().click();
  await history.getByText('Saved request',{exact:true}).waitFor();
  await page.screenshot({path:`${outDir}/04b_order_history_390.png`});

  // 4. Finance & fail-closed fictional IPO (no approved policy in private play)
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await game.waitFor();
  await game.getByRole('navigation',{name:'Game navigation'}).getByRole('button',{name:'COMPANY',exact:true}).click();
  await page.getByRole('navigation',{name:'Financial sections'}).getByRole('button',{name:'History',exact:true}).click();
  await page.getByRole('group',{name:'Transaction filters'}).getByRole('button',{name:'Summary',exact:true}).click();
  await page.getByRole('heading', { name: 'Balance flow' }).waitFor();
  await page.screenshot({ path: `${outDir}/05_finance_summary_390.png`, fullPage: true });
  await page.getByRole('navigation',{name:'Financial sections'}).getByRole('button', { name: 'Exchange', exact: true }).click();
  await page.getByRole('navigation',{name:'Finance tools'}).getByRole('button',{name:/IPO review/}).click();
  const ipoPreview=page.getByRole('button', { name: 'Preview IPO share issue', exact: true });
  await ipoPreview.waitFor();
  assert.equal(await ipoPreview.isDisabled(),true,'No approved private-play IPO policy may issue shares');
  await page.getByText(/IPO approval policy is not configured for this save|not reached the approved minimum operating age/).first().waitFor();
  assert.equal(await page.getByRole('heading',{name:'Confirm ipo-issue',exact:true}).count(),0);
  await page.screenshot({ path: `${outDir}/06_finance_ipo_390.png`, fullPage: true });

  // 5. Progression & high-density portrait (702x1536) + landscape (800x366) check
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'CHECKLIST', exact: true }).click();
  await page.getByRole('dialog', { name: 'Checklist' }).waitFor();
  await page.screenshot({ path: `${outDir}/07_progression_390.png`, fullPage: true });

  await page.setViewportSize({ width: 702, height: 1536 });
  await assertNoOverflow('progression-702');
  await page.setViewportSize({ width: 800, height: 366 });
  await assertNoOverflow('progression-800');

  }
  } else {
    await game.getByRole('button',{name:'Game settings'}).click();
    await game.getByRole('button',{name:'Save & recovery'}).click();
    const recovery=page.getByRole('main',{name:'Save and recovery'});
    await recovery.waitFor();
    const download=page.waitForEvent('download');
    await recovery.getByRole('button',{name:'Export recovery file'}).click();
    const checkpoint=await download;
    const checkpointPath=await checkpoint.path();
    await recovery.getByLabel('Restore matching recovery file').setInputFiles({name:'wrong.json',mimeType:'application/json',buffer:globalThis.Buffer.from('{}')});
    await recovery.getByRole('alert').waitFor();
    await recovery.getByLabel('Restore matching recovery file').setInputFiles(checkpointPath);
    await game.waitFor();
    assert.equal(await page.locator('#studio-intro').count(),0,'In-app return must not replay splash');
    await page.evaluate(key=>localStorage.removeItem(key),applicationChoice);
    await page.reload();
    await page.getByRole('heading',{name:'Recover local save'}).waitFor();
    assert.equal(await page.getByRole('heading',{name:'CREATE COMPANY',exact:true}).count(),0,'Missing config must not offer a replacement company');
    assert.equal(await page.getByRole('main',{name:'Railway guest entry'}).count(),0);
    assert.equal(await page.getByRole('button',{name:/reset save/i}).count(),0);
    await page.evaluate(([key,raw])=>localStorage.setItem(key,raw),[applicationChoice,savedRaw]);
    await page.getByRole('button',{name:'Retry opening saved company'}).click();
    await starterMarker.waitFor();
  }

  // 6. Reload & Resume verification
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await game.waitFor({timeout:30000});
  assert.equal(await page.getByRole('heading',{name:'CREATE COMPANY',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Resume guest company',exact:true}).count(),0);
  await game.waitFor({timeout:30000});

  if(energyQA){
    assert.equal(await quantity(activeUnit),settledDraw);
    assert.equal(await quantity(idleUnit),otherDraw);
    console.log('LIVE_ENERGY_RELOAD PASS');
  }
  assert.deepEqual(pageErrors, [], 'Unexpected page errors: ' + pageErrors.join('; '));
  assert.deepEqual(externalRequests, [], 'Unexpected external requests: ' + externalRequests.join('; '));
  if(launchOnly)console.log(`LAUNCH_UI PASS (${hub.id}, ${difficulty}, ${starter}; 390×844 and 320×640; recovery round trip, missing config preserved; no route action)`);
  else if(routeOnly)console.log(`ROUTE_UI PASS (${hub.id}, ${difficulty}, ${starter}; true rail destination, reviewed tickets, explicit quote/dispatch, compact A-Line, movement, arrival, resume)`);
  else console.log('PRIVATE_PLAY_UI_QA PASS (390x844, 702x1536, 800x366, splash+WebPs, dispatch, clock, buy-train, expand-yard, IPO, reload)');
  }
} finally {
  scripts.release();
  artManifest.release();
  await context.close();
  await browser.close();
  server.close();
}
