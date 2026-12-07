import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,extname,sep} from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright';

const [,,input,destination]=process.argv;
assert.ok(input&&destination,'Usage: verify_scheduling_visibility.mjs <sealed private bundle> <evidence dir>');
const dist=await realpath(input),out=resolve(destination);
await mkdir(out,{recursive:true});
const build=JSON.parse(await readFile(resolve(dist,'build-id.json'),'utf8'));
const profile=await mkdtemp(resolve(tmpdir(),'rc-timetable-player-'));
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost'),f=resolve(dist,url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
  if(!f.startsWith(dist+sep))throw Error('outside bundle');
  const bytes=await readFile(f);res.writeHead(200,{'Content-Type':MIME[extname(f)]??'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/';
const errors=[],evidence=[];
let context;
const openPage=async()=>{
 context=await chromium.launchPersistentContext(profile,{headless:true,viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce',serviceWorkers:'block'});
 const page=context.pages()[0]??await context.newPage();
 page.setDefaultTimeout(15000);
 page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(url);return page;
};
const game=p=>p.getByRole('main',{name:'Railway CEO gameplay'});
const nav=p=>game(p).getByRole('navigation',{name:'Game navigation'}).getByRole('button',{name:'TIMETABLE',exact:true});
async function openTimetable(p){
 if(!await nav(p).isVisible()){
  await game(p).getByTestId('ui05-marker-trn-01').click();
  const close=game(p).getByRole('button',{name:'Close train list',exact:true});
  if(await close.isVisible())await close.click();
 }
 await nav(p).click();
 const dialog=p.getByRole('dialog',{name:'TIMETABLE',exact:true});
 await dialog.waitFor();return dialog;
}
async function shot(p,label){
 await p.screenshot({path:resolve(out,'timetable-'+label+'.png'),animations:'disabled'});
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'horizontal overflow '+label);
 evidence.push(label);
}
async function saved(page){
 // Read only the disposable browser company created by this UI test.
 return page.evaluate(()=>new Promise((done,fail)=>{
  const db=window.indexedDB.open('railway-private-india-v1');
  db.onerror=()=>fail(db.error);
  db.onsuccess=()=>{
   const conn=db.result,all=conn.transaction('slots').objectStore('slots').getAll();
   all.onerror=()=>{conn.close();fail(all.error);};all.onsuccess=()=>{
    conn.close();const row=all.result.find(s=>s.key.endsWith(':active'));
    if(!row)return done(null);
    const {snapshot:s}=JSON.parse(row.seal.payload);
    return done({simTimeS:s.simTimeS,series:s.state.commercialSeries??[],trips:s.state.receipts.map(t=>[t.tripId,t.quote.plannedDepartureSimS]),events:s.pendingEvents.filter(e=>e.kind==='series.tick').map(e=>e.payload.seriesId)});
   };
  };
 }));
}
try{
 let p=await openPage();
 await p.getByRole('textbox',{name:'Company name',exact:true}).fill('Timetable visibility QA');
 await p.getByRole('combobox',{name:'Country',exact:true}).selectOption('IN');
 await p.getByRole('button',{name:'Select station',exact:true}).click();
 await p.getByRole('button',{name:/Mumbai/}).first().click();
 await p.getByRole('button',{name:'Easy',exact:true}).click();
 await p.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await p.getByRole('heading',{name:'RIVER FINCH',exact:true}).waitFor();
 await p.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await game(p).waitFor();
 let panel=await openTimetable(p);
 await panel.getByRole('button',{name:'Industry',exact:true}).click();
 const stock=panel.getByRole('region',{name:'Industrial stock',exact:true});
 await stock.getByText('Mineral reserved',{exact:true}).waitFor();
 await stock.getByText('Steel delivered',{exact:true}).waitFor();
 await shot(p,'01-industry-stock');
 await panel.getByRole('button',{name:'Timetable',exact:true}).click();
 await panel.getByLabel('Start in (sim minutes)',{exact:true}).fill('20');
 await panel.getByRole('button',{name:'Review recurring service',exact:true}).click();
 await panel.getByRole('region',{name:'Review timetable changes',exact:true}).waitFor();
 assert.equal((await saved(p)).series.length,0,'Review must not create the schedule');
 await shot(p,'02-reviewed-plan');
 await panel.getByRole('button',{name:'Confirm recurring service',exact:true}).click();
 await panel.getByText('Next automatic check',{exact:true}).waitFor();
 const registered=await saved(p),series=registered.series[0];assert.ok(series?.status==='running');
 assert.ok(registered.events.includes(series.seriesId));
 await shot(p,'03-active-plan');
 await context.close();context=null;
 p=await openPage();await game(p).waitFor();
 panel=await openTimetable(p);
 await panel.getByText('Next automatic check',{exact:true}).waitFor();
 const reopened=await saved(p);assert.equal(reopened.series[0].seriesId,series.seriesId);
 assert.equal(reopened.series[0].firstDepartureSimS,series.firstDepartureSimS);
 await shot(p,'04-reopened-plan');
 await panel.getByText('Departure check history (1)',{exact:true}).waitFor({timeout:65000});
 const active=await saved(p);const first=active.series[0].attempts[0];
 assert.ok(first?.tripId,'Expected real auto dispatch, observed '+JSON.stringify(first));
 assert.ok(active.trips.some(t=>t[0]===first.tripId));
 await panel.getByText('Departure check history (1)',{exact:true}).click();
 await shot(p,'05-actual-departure-check');
 await panel.getByRole('button',{name:'Review stopping repeats',exact:true}).click();
 await panel.getByRole('button',{name:'Confirm stopping repeats',exact:true}).click();
 await panel.getByText('cancelled',{exact:true}).waitFor();
 const stopped=await saved(p);
 assert.equal(stopped.series[0].status,'cancelled');
 assert.ok(!stopped.events.includes(series.seriesId));
 assert.ok(stopped.trips.some(t=>t[0]===first.tripId));
 await shot(p,'06-stopped-future-kept-trip');
 assert.deepEqual(errors,[]);
 await writeFile(resolve(out,'timetable-player-results.json'),JSON.stringify({sourceCommit:build.sourceCommit,platform:'mobile viewport Chromium; not Android',registeredAtGameSeconds:series.registeredAtSimS,plannedDeparture:series.firstDepartureSimS,firstAttempt:first,tripPreservedAfterStop:true,evidence},null,2)+'\n');
 console.log(JSON.stringify({sourceCommit:build.sourceCommit,firstAttempt:first,evidence}));
}finally{try{await context?.close();}finally{server.close();await rm(profile,{recursive:true,force:true});}}
