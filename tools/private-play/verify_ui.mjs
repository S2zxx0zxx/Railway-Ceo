import { chromium } from 'playwright';
import http from 'node:http';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { parseCliArgs, resolvePrivatePaths } from './paths.mjs';

const cli = parseCliArgs();
if (cli.help) {
  console.log('Usage: node tools/private-play/verify_ui.mjs [--bundle-dir <dir>] [--screenshots-dir <dir>] [--private-root <dir>]');
  process.exit(0);
}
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

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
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
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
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

const assertNoOverflow = async label => {
  const ok = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  assert.equal(ok, true, `Horizontal overflow at ${label}`);
};

try {
  // UI-01: verify the studio wordmark can paint before any game script executes.
  let releaseManifest;
  const manifestReleased = new Promise(resolve => { releaseManifest = resolve; });
  const holdManifest = async route => { await manifestReleased; await route.continue(); };
  await page.route('**/private-art-manifest.json', holdManifest);
  let releaseScripts;
  const scriptsReleased = new Promise(resolve => { releaseScripts = resolve; });
  const holdScript = async route => {
    await scriptsReleased;
    await route.continue();
  };
  await page.route('**/*.js', holdScript);
  try {
    await page.goto(origin, { waitUntil: 'commit' });
    const intro = page.locator('#studio-intro');
    await intro.waitFor({ state: 'visible' });
    await intro.locator('img').evaluate(img => img.decode());
    assert.equal(await intro.locator('img').evaluate(img => img.naturalWidth), 500);
    assert.equal(await intro.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(0, 0, 0)');
    assert.equal(await page.locator('#root').evaluate(el => el.inert), true);
    await page.screenshot({ path: `${outDir}/00_studio_intro_390.png` });
  } finally {
    releaseScripts();
    await page.unroute('**/*.js', holdScript);
  }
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
    releaseManifest();
    await page.unroute('**/private-art-manifest.json', holdManifest);
  }
  await page.locator('#game-loader').waitFor({ state: 'detached', timeout: 30000 });
  assert.equal(await page.locator('#root').evaluate(el => el.inert), false);

  // UI-03: reference form, modal, actual next step and durable creation.
  await page.getByRole('heading',{name:'CREATE COMPANY',exact:true}).waitFor({timeout:30000});
  await assertNoOverflow('company-create-390');
  const nextButton=page.getByRole('button',{name:'Select locomotive',exact:true});
  assert.equal(await nextButton.isDisabled(),true);
  assert.equal(await page.getByLabel('Company name').inputValue(),'');
  await page.getByLabel('Company name').fill('Deccan Express Rail');
  await page.getByRole('button',{name:'Select station',exact:true}).click();
  const stations=page.getByRole('dialog',{name:'Select station'});
  await stations.waitFor();
  assert.equal(await stations.getByRole('button').count(),10);
  assert.equal(await stations.getByRole('button',{name:/Chennai/}).isDisabled(),true);
  await page.screenshot({path:`${outDir}/01_station_modal_390.png`});
  await stations.getByRole('button',{name:'New Delhi',exact:true}).click();
  await page.getByRole('button',{name:'Easy',exact:true}).click();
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
  assert.equal(await page.getByLabel('Company name').inputValue(),'Deccan Express Rail');
  await nextButton.click();
  await loco.getByRole('heading',{name:'RIVER FINCH',exact:true}).waitFor();
  await loco.getByRole('button',{name:'Select locomotive',exact:true}).click();
  const game=page.getByRole('main',{name:'Railway CEO gameplay'});
  await game.waitFor({timeout:30000});
  await assertNoOverflow('gameplay-390');
  await game.getByRole('button',{name:'CREATE NEW ROUTE'}).waitFor();
  await page.screenshot({path:`${outDir}/02_gameplay_tutorial_390.png`});
  await game.getByRole('button',{name:'CREATE NEW ROUTE'}).click({timeout:90000});
  await game.getByRole('button',{name:'SUGGEST ROUTE'}).click();
  await game.getByRole('button',{name:'PREPARE DEPARTURE'}).click({timeout:90000});
  const licence=game.getByRole('button',{name:'CONFIRM LICENCE'});
  const depart=game.getByRole('button',{name:'DEPART',exact:true});
  await Promise.race([licence.waitFor({timeout:90000}),depart.waitFor({timeout:90000})]);
  if(await licence.isVisible())await licence.click();
  await depart.click({timeout:90000});
  const receipt=game.getByRole('region',{name:'Departure summary'});
  await receipt.waitFor({timeout:90000});
  await page.screenshot({path:`${outDir}/03_departure_390.png`});
  await game.getByRole('button',{name:'Close departure summary'}).click();
  const marker=game.getByTestId('ui05-marker-trn-01');
  const before=await marker.evaluate(el=>[el.getAttribute('data-x'),el.getAttribute('data-y')]);
  await page.waitForFunction(([x,y])=>{const el=document.querySelector('[data-testid="ui05-marker-trn-01"]');return !!el&&(el.getAttribute('data-x')!==x||el.getAttribute('data-y')!==y);},before,{timeout:120000});
  await game.getByRole('button',{name:'Zoom in',exact:true}).click();
  await game.getByRole('button',{name:'Zoom out',exact:true}).click();
  await page.screenshot({path:`${outDir}/03_map_running_390.png`});
  await game.getByRole('button',{name:'YARD',exact:true}).click();
  // 3. Operations: Fleet, Yard expand, Catalogue buy 2nd train (with 3D WebP!), Receipts
  await page.getByRole('heading', { name: 'Operations control' }).waitFor();
  await page.getByRole('navigation').getByRole('button', { name: 'Yard', exact: true }).click();
  await page.getByRole('button', { name: /Expand yard-ndls-main/ }).click();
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
  await page.getByLabel('Preview model').selectOption({ index: 1 });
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

  // 4. Finance & Virtual IPO issue
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await game.waitFor();
  await page.getByRole('button', { name: 'Finance', exact: true }).click();
  await page.getByRole('heading', { name: 'Cash is not profit' }).waitFor();
  await page.screenshot({ path: `${outDir}/05_finance_summary_390.png`, fullPage: true });
  await page.getByRole('navigation').getByRole('button', { name: 'Company', exact: true }).click();
  await page.getByRole('button', { name: 'Preview IPO share issue', exact: true }).click();
  await page.getByRole('heading', { name: 'Confirm ipo-issue', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Confirm financial commit', exact: true }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${outDir}/05b_after_ipo.png`, fullPage: true });
  {
    const ipoAlerts = await page.getByRole('alert').allInnerTexts();
    if (ipoAlerts.length) console.log('ALERTS after IPO commit:', ipoAlerts);
  }
  await page.getByRole('status').filter({ hasText: /Committed:/ }).waitFor({ timeout: 20000 });
  await page.screenshot({ path: `${outDir}/06_finance_ipo_390.png`, fullPage: true });

  // 5. Progression & high-density portrait (702x1536) + landscape (800x366) check
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'CHECKLIST', exact: true }).click();
  await page.getByRole('heading', { name: 'Company progression' }).waitFor();
  await page.screenshot({ path: `${outDir}/07_progression_390.png`, fullPage: true });

  await page.setViewportSize({ width: 702, height: 1536 });
  await assertNoOverflow('progression-702');
  await page.setViewportSize({ width: 800, height: 366 });
  await assertNoOverflow('progression-800');

  // 6. Reload & Resume verification
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await game.waitFor({timeout:30000});
  assert.equal(await page.getByRole('heading',{name:'CREATE COMPANY',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Resume guest company',exact:true}).count(),0);
  await game.waitFor({timeout:30000});

  assert.deepEqual(pageErrors, [], 'Unexpected page errors: ' + pageErrors.join('; '));
  assert.deepEqual(externalRequests, [], 'Unexpected external requests: ' + externalRequests.join('; '));
  console.log('PRIVATE_PLAY_UI_QA PASS (390x844, 702x1536, 800x366, splash+WebPs, dispatch, clock, buy-train, expand-yard, IPO, reload)');
} finally {
  await context.close();
  await browser.close();
  server.close();
}
