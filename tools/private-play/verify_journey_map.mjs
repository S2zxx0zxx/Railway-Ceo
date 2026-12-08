import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright';

const [,,input,destination,mode]=process.argv;
assert.ok(input&&destination,'Usage: verify_journey_map.mjs <private bundle> <evidence directory> [baseline|chord|direct|compare-v2]');
const direct=mode==='direct',compareV2=mode==='compare-v2',chord=mode==='chord'||direct||compareV2;
const stationIds=direct?['s-hwh','s-bwn']:chord?['s-hwh','s-dkae','s-kqu','s-bwn']:['s-hwh','s-kgp','s-tata'];
const nextStation=direct?/Barddhaman/:chord?/Dankuni/:/Kharagpur/;
const baseline=mode==='baseline'||compareV2,dist=resolve(input),out=resolve(destination);
await mkdir(out,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.json':'application/json'};
const server=createServer(async(req,res)=>{
 try{
  const p=new URL(req.url,'http://localhost').pathname;
  const f=resolve(dist,p==='/'?'index.html':'.'+p);
  if(!f.startsWith(dist+sep))return res.writeHead(404).end();
  const body=await readFile(f);res.writeHead(200,{'Content-Type':types[extname(f)]??'application/octet-stream','Cache-Control':'no-store'}).end(body);
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true});
replay: try{
 const page=await browser.newPage({viewport:{width:390,height:854},hasTouch:true,isMobile:true,reducedMotion:'no-preference',serviceWorkers:'block'});
 page.setDefaultTimeout(22000);
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 const shot=async name=>{
  await page.screenshot({path:resolve(out,name+'.png'),animations:'disabled'});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 };
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.getByRole('textbox',{name:'Company name',exact:true}).fill('Journey Map QA');
 await page.getByRole('combobox',{name:'Country',exact:true}).selectOption('IN');
 await page.getByRole('button',{name:'Select station',exact:true}).click();
 await page.getByRole('button',{name:/Howrah/}).click();
 await page.getByRole('button',{name:'Easy',exact:true}).click();
 await page.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await page.getByRole('heading',{name:'RIVER FINCH',exact:true}).waitFor();
 await page.getByRole('button',{name:'Select locomotive',exact:true}).click();
 const game=page.getByRole('main',{name:'Railway CEO gameplay'});await game.waitFor();
 const marker=game.getByTestId('ui05-marker-trn-01');
 await page.getByRole('button',{name:'Map layers',exact:true}).click();
 if(!baseline){
  const terrain=page.getByRole('button',{name:'Light terrain',exact:true});
  await terrain.waitFor();await terrain.click();
  await game.locator('[data-light-terrain=true][data-satellite-backdrop=ready]').waitFor();
  await game.locator('[data-geographic-backdrop=ready]').waitFor();
  await shot('00-light-terrain');
  await page.reload();
  await game.locator('[data-light-terrain=true][data-satellite-backdrop=ready]').waitFor();
  await page.getByRole('button',{name:'Map layers',exact:true}).click();
  assert.equal(await terrain.getAttribute('aria-pressed'),'true');
 }
 await page.getByRole('button',{name:'Physical map',exact:true}).click();
 if(direct){
  await game.getByRole('button',{name:'YARD',exact:true}).click();
  const howrah=page.locator('.rf-sub').filter({has:page.getByText(/yard-hwh-main · Howrah/i)});
  await howrah.getByText('Station route coverage',{exact:true}).click();
  assert.ok(await howrah.getByText('Configured outbound paths',{exact:true}).isVisible());
  assert.ok(await howrah.getByText(/configured routes, not unlocked services/i).isVisible());
  await shot('00b-yard-coverage');
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await game.waitFor();
 }
 assert.equal(await game.locator('[data-journey-stop],[data-eligible-track-preview],[data-destination-station]').count(),0);
 await marker.click();
 await game.getByRole('button',{name:'CREATE NEW ROUTE'}).click();
 const picker=game.getByRole('region',{name:'Route selection'});
 await picker.waitFor();
 assert.equal(await picker.locator('button[aria-pressed=true]').first().textContent(),'PAX');
 if(!baseline){
  const layers=game.locator('[data-eligible-track-preview]');
  assert.equal(await layers.count(),0);
  await picker.getByRole('button',{name:'Preview eligible tracks',exact:true}).click();
  assert.ok((await layers.getAttribute('d')).length>80);
  await shot('01-eligible-track-preview');
 }
 await game.locator(`[data-destination-station="${stationIds.at(-1)}"]`).press('Enter');
 if(chord){
  const choices=game.getByRole('region',{name:'Services to selected destination'});
  if(compareV2){
   assert.equal(await choices.getByText(/80 km\/h game cap/).count(),0);
   await shot('01b-before-service-choices');
   assert.deepEqual(errors,[]);
   break replay;
  }
  assert.equal(await choices.getByText(/80 km\/h game cap/).count(),2);
  assert.equal(await choices.getByText(/Stops at Dankuni and Kamarkundu/).count(),2);
  await shot('01b-service-pattern-choices');
 }
 await game.locator(direct?'[data-route-template="b01-howrah-chord-regional-hwh-bwn--rc-dp-01"]':chord?'[data-route-template="b01-chord-stops-cap80-hwh-bwn--rc-dp-01"]':'[data-route-template="hwh-tata-local--rc-dp-01"]').click();
 const preview=game.getByRole('region',{name:'Selected route',exact:true});await preview.waitFor();
 await shot('02-selected-route');
 if(!baseline){
  const stops=game.locator('[data-journey-layer=preview] [data-journey-stop]');
  assert.deepEqual(await stops.evaluateAll(es=>es.map(e=>e.dataset.journeyStop)),stationIds);
  assert.equal(await game.locator('[data-eligible-track-preview]').count(),0);
  await preview.getByText('Stops on this service',{exact:true}).click();
  const svg=game.locator('.rc-map-plane > svg');
  const old=await svg.getAttribute('viewBox');
  await preview.getByRole('button',{name:nextStation}).click();
  assert.notEqual(await svg.getAttribute('viewBox'),old);
  await shot('03-focus-intermediate');
  await preview.getByText('Stops on this service',{exact:true}).click();
 }
 await preview.getByRole('button',{name:'REVIEW TICKET',exact:true}).click();
 const ticket=game.getByRole('region',{name:'Route and ticket review'});await ticket.waitFor();
 const stopList=await ticket.getByRole('list',{name:'Ordered station stops'}).getByRole('listitem').allTextContents();
 assert.equal(stopList.length,stationIds.length);assert.match(stopList[1],nextStation);
 if(chord&&!direct)assert.ok(await ticket.getByText(/80 km\/h game cap/).isVisible());
 await shot('04-itinerary-ticket');
 const prepare=ticket.getByRole('button',{name:/^(PREPARE DEPARTURE|PREVIEW ROUTE LICENCE)$/});
 await prepare.click();
 const confirm=ticket.getByRole('button',{name:'CONFIRM LICENCE',exact:true});
 const depart=ticket.getByRole('button',{name:'DEPART',exact:true});
 await confirm.or(depart).first().waitFor();
 if(await confirm.isVisible())await confirm.click();
 await depart.click();
 const summary=game.getByRole('region',{name:'Departure summary'});await summary.waitFor();
 await summary.getByRole('button',{name:'Close departure summary'}).click();
 const close=game.getByRole('button',{name:'Close train list'});
 if(await close.isVisible())await close.click();
 if(direct){
  await game.getByRole('button',{name:'Open train list',exact:true}).click();
  await game.getByRole('button',{name:/^Open .* train details$/}).first().click();
  const drawer=game.getByRole('complementary',{name:'Train list'});
  const next=drawer.getByText('Next scheduled stop',{exact:true});
  await next.waitFor();
  assert.match(await next.locator('..').innerText(),/Barddhaman/);
  assert.ok(await drawer.getByText('Pass-through ahead',{exact:true}).isVisible());
  await shot('04b-running-details-pass-through');
  await drawer.getByRole('button',{name:'LOCATE THIS TRAIN',exact:true}).click();
  await drawer.waitFor({state:'hidden'});
  assert.ok(await marker.isVisible());
  await shot('04c-located-train');
 }
 const live=game.locator('[data-journey-layer=active]');
 let hasLiveSvgTween=false;
 if(!baseline){
  await live.waitFor();
  assert.equal(await live.locator('[data-stop-state=next]').getAttribute('data-journey-stop'),stationIds[1]);
  assert.equal(await game.locator('[data-selected-route],[data-eligible-track-preview]').count(),0);
  const follow=game.getByRole('button',{name:'Follow selected train',exact:true});
  await follow.click();assert.equal(await follow.getAttribute('aria-pressed'),'true');
  const at=await marker.getAttribute('data-x');
  await page.waitForFunction(old=>document.querySelector('[data-testid="ui05-marker-trn-01"]').getAttribute('data-x')!==old,at);
  // Motion is an SVG renderer projection. The accompanying unit case proves
  // crossing a junction keeps the exact shared node in the animation.
  await page.waitForFunction(()=>!!document.querySelector('[data-testid="ui05-marker-trn-01"] animateTransform'),null,{timeout:30000});
  hasLiveSvgTween=true;
  assert.equal(await game.locator('[data-archive-station]').count(),0,'Archive labels must not crowd a live itinerary');
  await follow.click();assert.equal(await follow.getAttribute('aria-pressed'),'false');
 }else assert.equal(await live.count(),0);
 await shot('05-running-train');
 if(chord){
  await page.reload();
  await game.waitFor();
  await live.waitFor();
  assert.deepEqual(await live.locator('[data-journey-stop]').evaluateAll(es=>es.map(e=>e.dataset.journeyStop)),stationIds);
  await shot('06-reopened-active-trip');
 }

 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({baseline,stopList,hasLiveSvgTween,build:JSON.parse(await readFile(resolve(dist,'build-id.json'),'utf8'))}));
}finally{await browser.close();server.close();}
