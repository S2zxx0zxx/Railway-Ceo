import {chromium,firefox} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
mkdirSync('r49-evidence',{recursive:true});
const engines={chromium,firefox},results=[];
async function poll(check,label){for(let i=0;i<120;i++){if(await check())return;await new Promise(r=>setTimeout(r,250));}throw Error('Timed out: '+label);}
for(const [engine,launcher] of Object.entries(engines)){
 const b=await launcher.launch({headless:true}),ctx=await b.newContext({viewport:{width:360,height:800},reducedMotion:'reduce'}),p=await ctx.newPage(),errors=[],external=[];
 ctx.on('page',page=>page.on('pageerror',e=>errors.push(String(e))));p.on('pageerror',e=>errors.push(String(e)));
 ctx.on('request',r=>{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&u.origin!=='http://127.0.0.1:4189')external.push(r.url());});
 const btn=name=>p.getByRole('button',{name,exact:true}),nav=name=>p.getByRole('navigation').getByRole('button',{name,exact:true}),backup=()=>p.evaluate(()=>r47Qa.export()),ready=()=>p.getByText('Guest company ready',{exact:true}).waitFor(),idle=()=>p.locator('main[aria-busy="false"]').waitFor();
 const task=name=>p.getByRole('navigation',{name:'Finance tools'}).getByRole('button',{name,exact:true});
 const finance=()=>p.evaluate(()=>r49Qa.finance()),management=()=>p.evaluate(()=>r49Qa.management()),progress=()=>p.evaluate(()=>r49Qa.progression());
 // A horizontal/vertical SVG path has a zero-height/width geometric bbox,
 // despite a visible painted stroke. Check actual stroke geometry and its
 // screen projection, rather than Playwright's element-box visibility.
 async function visibleRoute(){
  const diagram=p.getByRole('img',{name:'Synthetic railway diagram'});
  await diagram.waitFor({state:'visible'});
  const path=p.getByTestId('c32-route-edge').first();
  await path.waitFor({state:'attached'});
  await diagram.scrollIntoViewIfNeeded();
  const painted=await path.evaluate(e=>{
   const style=getComputedStyle(e),length=e.getTotalLength(),matrix=e.getScreenCTM(),svg=e.ownerSVGElement;
   if(!matrix||!svg||!(length>0)||style.stroke==='none'||!(parseFloat(style.strokeWidth)>0)||style.display==='none'||style.visibility!=='visible'||Number(style.opacity)<=0||Number(style.strokeOpacity)<=0)return false;
   const local=e.getPointAtLength(length/2),point=local.matrixTransform(matrix),rect=svg.getBoundingClientRect();
   return e.isPointInStroke(local)&&point.x>=Math.max(0,rect.left)&&point.x<=Math.min(innerWidth,rect.right)&&point.y>=Math.max(0,rect.top)&&point.y<=Math.min(innerHeight,rect.bottom);
  });
  assert.equal(painted,true,engine+' selected route has a painted stroke inside visible map');
 }
 async function fit(name){for(const [width,height] of [[320,568],[360,800],[800,366],[1024,768]]){await p.setViewportSize({width,height});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,engine+' '+name+' '+width);if(width===360||width===800)await p.screenshot({path:'r49-evidence/'+engine+'-'+name+'-'+width+'.png',fullPage:true});}}
 async function commit(label,heading,confirm){const before=await backup();await btn(label).click();await p.getByRole('heading',{name:heading,exact:true}).waitFor();assert.deepEqual(await backup(),before);await btn(confirm).click();await p.getByRole('status').filter({hasText:/Committed:|Dispatched/}).waitFor();await idle();}
 try{
  await p.goto('http://127.0.0.1:4189/');await btn('Start guest company').waitFor();await p.getByText('Offline cache ready',{exact:true}).waitFor();await btn('Start guest company').click();await ready();await fit('guest');
  await btn('Finance').click();await p.getByRole('heading',{name:'Transactions',exact:true}).waitFor();await nav('Energy').click();await task('Buy energy').click();await p.getByLabel('Energy unit',{exact:true}).selectOption('mL');await p.getByLabel('Energy quantity',{exact:true}).fill('0.1');
  const pre=await finance();await commit('Preview energy purchase','Buy energy','Confirm financial commit');const bought=await finance();assert.equal(BigInt(pre.finance.accounting.liquidityView.cashMinor)-BigInt(bought.finance.accounting.liquidityView.cashMinor),200n);assert.equal(bought.finance.energy.inventory[0].onHand,'400');await fit('finance');await nav('History').click();const history=p.getByRole('group',{name:'Transaction filters'});await history.getByRole('button',{name:'Summary',exact:true}).click();await task('Statements').click();await p.getByText('Full statements',{exact:true}).click();await p.getByRole('heading',{name:'Balance sheet',exact:true}).waitFor();await p.getByRole('navigation',{name:'Financial sections'}).getByRole('button',{name:'History',exact:true}).click();await history.getByRole('button',{name:'Expenses',exact:true}).click();await p.locator('details.rf-transaction[data-cash-direction=out]').first().waitFor();await fit('ledger');await nav('Bank').click();await p.getByRole('heading',{name:'Bank position',exact:true}).waitFor();await fit('bank');await nav('Company').click();await p.getByRole('heading',{name:'Net worth',exact:true}).waitFor();await fit('company');await nav('Staff').click();await p.getByRole('heading',{name:'Workforce & payroll',exact:true}).waitFor();await fit('staff');await btn('Back').click();await ready();
  await btn('Operations').click();await p.getByText('Available cash',{exact:true}).waitFor();await p.getByRole('button',{name:/^t1 · Fictional engine/}).click();await nav('Routes').click();await p.getByLabel('Configured compatible route').selectOption('service-template');await commit('Issue departure quote','Confirm Issue departure quote','Confirm commit');await commit('Dispatch locked quote','Confirm Dispatch locked quote','Confirm commit');assert.equal((await management()).management.rows.find(x=>x.trainId==='t1').state,'RUNNING');await fit('operations');await btn('Back').click();await ready();
  // C32: real guest save, actual R33 projection and existing C11 module worker.
  await btn('Railway map').click();await p.getByRole('heading',{name:'Railway map',exact:true}).waitFor();
  await p.getByTestId('c32-train-t1').waitFor();await p.getByLabel('Train',{exact:true}).selectOption('t1');
  const diagram=p.getByRole('img',{name:'Synthetic railway diagram'}),beforeCamera=await diagram.getAttribute('viewBox');
  await btn('Locate train').click();assert.notEqual(await diagram.getAttribute('viewBox'),beforeCamera);
  await btn('Follow train').click();assert.equal(await btn('Stop following').getAttribute('aria-pressed'),'true');
  await btn('Stop following').click();await p.getByRole('button',{name:'Zoom in'}).click();await btn('Reset').click();
  await p.getByLabel('Tracks',{exact:true}).uncheck();await p.getByLabel('Tracks',{exact:true}).check();
  await p.getByLabel('Configured template').selectOption('service-template');await p.getByLabel('Origin station').selectOption('s-a');await p.getByLabel('Destination station').selectOption('s-b');
  const prePreview=await management();await btn('Preview routes').click();await p.getByLabel('Route alternatives results').waitFor();await visibleRoute();
  assert.equal((await management()).management.trips.length,prePreview.management.trips.length);assert.equal((await management()).management.quotes.length,prePreview.management.quotes.length);
  await btn('Cancel preview').click();assert.equal(await p.getByTestId('c32-route-edge').count(),0);
  assert.equal(await btn('Install region').isDisabled(),true);assert.equal(await btn('Remove region').isDisabled(),true);
  await fit('map');await btn('Back').click();await ready();
  console.log('C32_MAP PASS '+engine+' actual fleet projection, focus/follow, layers, module-worker route preview/cancel, unavailable region controls and responsive viewports');

  // Synthetic QA-only elapsed sample; real R40 worker and durable settlement, no fake receipt.
  const advanced=await p.evaluate(()=>r49Qa.advanceTrip());assert.equal(advanced.catchupPending,false);assert.equal(advanced.snapshot.state.closures.length,1);await btn('Operations').click();await p.getByText('Available cash',{exact:true}).waitFor();await nav('Receipts').click();await p.getByText('Actual accounting postings',{exact:true}).first().waitFor();assert.equal((await management()).management.trips.filter(t=>t.closure?.outcome==='settled').length,1);await btn('Back').click();await ready();
  await btn('Progression').click();const mission=p.locator('section').filter({has:p.getByRole('heading',{name:'first-trip',exact:true})});await mission.getByRole('button',{name:'Claim recognition'}).waitFor();const earned=await progress();await mission.getByRole('button',{name:'Claim recognition'}).click();await mission.getByRole('button',{name:'Claimed'}).waitFor();assert.equal((await progress()).view.snapshot.checksum,earned.view.snapshot.checksum);const points=p.locator('section').filter({has:p.getByRole('heading',{name:'earned-trip',exact:true})});await points.getByRole('button',{name:'Claim 7 earned points'}).click();await points.getByRole('button',{name:'Claimed'}).waitFor();assert.equal((await progress()).earnedPoints,7);await p.getByText(/QA simulated rival · Simulated/).waitFor();await fit('progression');await btn('Back').click();await ready();
  await btn('Operations').click();await p.getByText('Available cash',{exact:true}).waitFor();await nav('Catalogue').click();await p.getByRole('heading',{name:'Orders',exact:true}).waitFor();assert.equal(await btn('Choose starter / order or purchase').isDisabled(),true);await fit('catalogue');await btn('Back').click();await ready();
  // Trigger a real one-copy failure while the shared runner is already bound.
  await btn('Operations').click();await p.getByText('Available cash',{exact:true}).waitFor();
  await p.evaluate(()=>new Promise((resolve,reject)=>{const q=indexedDB.open('r47-qa-guest');q.onerror=()=>reject(q.error);q.onsuccess=()=>{const db=q.result,tx=db.transaction('slots','readwrite'),store=tx.objectStore('slots'),rows=store.getAll();rows.onsuccess=()=>{const active=rows.result.find(x=>x.key.endsWith(':active'));if(!active){reject(Error('missing active slot'));return;}store.put({...active,seal:{...active.seal,payload:'corrupt'}});};tx.oncomplete=()=>{db.close();resolve(true);};tx.onerror=()=>reject(tx.error);};}));
  await btn('Back').click();await p.getByText('Save recovery required',{exact:true}).waitFor();await btn('Recover latest mirror').click();await p.getByText('Latest authenticated mirror restored.').waitFor();await ready();
  const recovered=await p.evaluate(()=>r47Qa.read());await btn('Continue offline catch-up').click();await poll(async()=>(await p.evaluate(()=>r47Qa.read())).revision>recovered.revision,'durable catch-up after recovery');await ready();
  assert.equal((await progress()).missions.find(m=>m.id==='first-trip').claim.reward,'recognition');
  const sealed=await backup();const persisted=JSON.parse(sealed.payload);await p.reload();await btn('Resume guest company').waitFor();await poll(()=>p.evaluate(()=>!!navigator.serviceWorker.controller),'service worker controller');await ctx.setOffline(true);await p.reload();await btn('Resume guest company').click();await ready();await btn('Railway map').click();await p.getByTestId('c32-train-t1').waitFor();await p.getByLabel('Train',{exact:true}).selectOption('t1');await p.getByLabel('Configured template').selectOption('service-template');await p.getByLabel('Origin station').selectOption('s-a');await p.getByLabel('Destination station').selectOption('s-b');await btn('Preview routes').click();await visibleRoute();await btn('Back').click();await ready();console.log('C32_OFFLINE_MAP PASS '+engine+' precached local route worker');await btn('Progression').click();await mission.getByRole('button',{name:'Claimed'}).waitFor();const after=JSON.parse((await backup()).payload);assert.ok(after.journal.some(x=>x.kind==='achievement'));assert.equal((await progress()).earnedPoints,7);assert.ok(after.journal.some(x=>x.kind==='finance'));assert.ok(after.journal.some(x=>x.kind==='finance'));assert.ok(after.journal.some(x=>x.kind==='dispatch'));assert.equal(after.snapshot.state.closures.length,1);assert.ok(after.revision>=persisted.revision);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  results.push({engine,revision:after.revision,configuration:after.configurationSha256,closureCount:after.snapshot.state.closures.length,externalRequests:external.length,viewports:4,screens:10,scope:'synthetic QA-only user loop; not approved launch geography'});
  console.log('R49_INTEGRATED PASS '+engine+' actual finance purchase, quote/dispatch, worker settlement, recognition, catalogue, live mirror recovery/rebind, offline reload and four viewport sizes');
   // Dedicated configured C34 fixture: real UI previews and durable commits,
  // deliberately separate from the original movement fixture.
  await ctx.setOffline(false);await p.goto('http://127.0.0.1:4189/?coverage=finance');await btn('Start guest company').click();await ready();await btn('Finance').click();await p.getByRole('heading',{name:'Transactions',exact:true}).waitFor();await nav('Energy').click();
  await task('Storage details').click();await commit('Preview mL capacity upgrade','Expand storage','Confirm financial commit');
  assert.equal((await finance()).finance.energy.inventory.find(x=>x.unit==='mL').capacity,'1100');
  await p.getByRole('navigation',{name:'Financial sections'}).getByRole('button',{name:'Energy',exact:true}).click();await task('Consultants').click();await commit('Preview mL consultant','Hire consultant','Confirm financial commit');
  await nav('Staff').click();await task('Hire staff').click();await p.getByLabel('Staff role').selectOption('office');await p.getByLabel('Employee ID').fill('c39-office');
  await commit('Preview hire staff','Hire staff','Confirm financial commit');
  assert.ok((await finance()).finance.workforce.employees.some(x=>x.employeeId==='c39-office'&&x.firedAtSimS===null));
  await p.getByRole('navigation',{name:'Financial sections'}).getByRole('button',{name:'Staff',exact:true}).click();await task('Staff roster').click();
  await commit('Preview terminate employment','End employment','Confirm financial commit');
  assert.ok((await finance()).finance.workforce.employees.some(x=>x.employeeId==='c39-office'&&x.firedAtSimS!==null));
  await btn('Back').click();await ready();await p.reload();await btn('Resume guest company').click();await ready();assert.equal((await finance()).finance.energy.inventory.find(x=>x.unit==='mL').capacity,'1100');
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('C39_CONFIGURED_FINANCE PASS '+engine+' capacity, consultant, employment, preview no mutation and durable reload');
 }finally{await ctx.close();await b.close();}
}
assert.equal(results[0].configuration,results[1].configuration);
writeFileSync('r49-evidence/matrix.json',JSON.stringify(results,null,2)+'\n');
