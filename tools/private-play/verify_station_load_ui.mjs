import assert from 'node:assert/strict';
import {readFile,realpath,mkdtemp,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,extname,sep} from 'node:path';
import {createServer} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';

assert.ok([3,4].includes(process.argv.length),'Usage: verify_station_load_ui.mjs <sealed private bundle> [screenshots]');
const screenshots=process.argv[3]?resolve(process.argv[3]):null;
if(screenshots)await mkdir(screenshots,{recursive:true});
const candidate=await realpath(process.argv[2]);
const build=JSON.parse(await readFile(resolve(candidate,'build-id.json'),'utf8'));
const profile=await mkdtemp(resolve(tmpdir(),'rcep0-playwright-'));
const dir=candidate;
let context;
const content={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=createServer(async (req,res)=>{
 try{
  const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const file=resolve(dir,path==='/'?'index.html':'.'+path);
  if(!file.startsWith(dir+sep))throw Error('invalid request');
  res.writeHead(200,{'Content-Type':content[extname(file)]??'application/octet-stream','Cache-Control':'no-store'});
  res.end(await readFile(file));
 }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/';
const errors=[];
const persistent=async ()=>{
 context=await chromium.launchPersistentContext(profile,{headless:true,viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce',serviceWorkers:'block'});
 const page=context.pages()[0]??await context.newPage();
 page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(url);return page;
};
const game=p=>p.getByRole('main',{name:'Railway CEO gameplay'});
async function saved(page){
 // Inspect only the deliberately generated disposable local company's save.
 // No application bypass, write, or access to its HMAC key.
 return page.evaluate(()=>new Promise((resolve,reject)=>{
  const q=indexedDB.open('railway-private-india-v1');
  q.onerror=()=>reject(q.error);q.onsuccess=()=>{
   const db=q.result;
   try{
    const request=db.transaction('slots').objectStore('slots').getAll();
    request.onerror=()=>{db.close();reject(request.error);};
    request.onsuccess=()=>{
     db.close();
     const slot=request.result.find(x=>x.key.endsWith(':active'));
     if(!slot){resolve(null);return;}
     const b=JSON.parse(slot.seal.payload),s=b.snapshot;
     resolve({config:b.configurationSha256,revision:b.revision,sim:s.simTimeS,
       speed:b.clock?.policy.simSecondsPerWallSecond,watermark:b.clock?.wallHighMs,
       receipts:s.state.receipts.map(r=>({tripId:r.tripId,templateId:r.templateId,payloadKg:r.payloadKg,payloadSlotsKg:r.payloadSlotsKg})),
       closure:s.state.closures,settlements:b.journal.flatMap(r=>r.kind==='catchup'?r.result.settled:[]),
       financeActions:s.state.accounting.transactions.filter(t=>t.action.type==='settle-trip').map(t=>t.action.tripId),
       equity:s.state.equity,choice:localStorage.getItem('railway_private_choice_v1')});
    };
   }catch(e){db.close();reject(e);}
  };
 }));
}
async function until(p,check,ms=30000){
 const deadline=Date.now()+ms;
 let most;
 for(;Date.now()<deadline;){
  most=await saved(p);
  if(most&&check(most))return most;
  await delay(260);
 }
 throw Error('durable condition not observed: '+JSON.stringify(most));
}
try{
 let p=await persistent();
 await p.getByRole('textbox',{name:'Company name',exact:true}).fill('Station Load QA');
 await p.getByRole('combobox',{name:'Country',exact:true}).selectOption('IN');
 await p.getByRole('button',{name:'Select station',exact:true}).click();
 await p.getByRole('button',{name:/Howrah/}).click();
 await p.getByRole('button',{name:'Easy',exact:true}).click();
 await p.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await p.getByRole('heading',{name:'RIVER FINCH',exact:true}).waitFor();
 await p.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await game(p).waitFor();
 const before=await until(p,x=>JSON.parse(x.choice).segmentPayloadRevision==='station-booked-payload-v1');
 assert.equal(before.receipts.length,0);
 const marker=game(p).getByTestId('ui05-marker-trn-01');
 await marker.click();
 await game(p).getByRole('button',{name:'CREATE NEW ROUTE'}).click();
 const picker=game(p).getByRole('region',{name:'Route selection'});
 await picker.getByText('Choose a destination by name').click();
 const configured=picker.locator('[data-route-template="hwh-tata-local--rc-dp-01"]');
 assert.match(await configured.textContent(),/Passengers: Howrah.+to Kharagpur/i);
 assert.equal(await picker.locator('[data-route-template="hwh-tata--rc-dp-01"]').count(),1);
 await configured.click();
 await game(p).getByRole('button',{name:'REVIEW TICKET',exact:true}).click();
 const review=game(p).getByRole('region',{name:'Route and ticket review'});
 await review.getByText('Where bookings travel',{exact:true}).waitFor();
 await review.getByRole('button',{name:'PREVIEW ROUTE LICENCE',exact:true}).click();
 await review.getByRole('button',{name:'CONFIRM LICENCE',exact:true}).click();
 await review.getByRole('button',{name:'DEPART',exact:true}).click();
 const summary=game(p).getByRole('region',{name:'Departure summary'});
 const byLeg=summary.getByRole('region',{name:'Booked payload by leg'});
 await byLeg.getByText('Empty',{exact:true}).waitFor();
 const departed=await until(p,x=>x.receipts.length===1);
 const [trip]=departed.receipts;
 assert.equal(trip.templateId,'hwh-tata-local--rc-dp-01');
 assert.ok(trip.payloadKg>0);
 assert.deepEqual(trip.payloadSlotsKg,[trip.payloadKg,0]);
 await byLeg.getByText(new RegExp(trip.payloadKg.toLocaleString('en-IN')+' kg')).waitFor();
 if(screenshots){
  await p.screenshot({path:resolve(screenshots,'14-paid-departure-booked-payload.png')});
  await summary.getByRole('button',{name:'Close departure summary',exact:true}).click();
  await game(p).getByRole('button',{name:/Open .+ train details/i}).click();
  const operations=game(p).getByRole('region',{name:'Train operations',exact:true});
  await operations.getByText('Current speed',{exact:true}).waitFor();
  await operations.getByText('Expected ETA (sim)',{exact:true}).waitFor();
  await operations.getByText('Diesel held',{exact:true}).waitFor();
  // Require a real clock-driven sample after departure; 0 km/h at the
  // opening instant alone is not evidence that the telemetry updates.
  await p.waitForFunction(()=>{
   const rows=[...document.querySelectorAll('[aria-label="Train operations"] dt')];
   const val=(label)=>parseFloat(rows.find(row=>row.textContent===label)?.nextElementSibling?.textContent?.replaceAll(',','')??'0');
   return val('Current speed')>0&&val('Distance travelled')>0;
  },undefined,{timeout:25000});
  await operations.scrollIntoViewIfNeeded();
  await p.screenshot({path:resolve(screenshots,'15-live-speed-distance-eta-load.png')});
  await operations.getByRole('button',{name:'OPEN TRIP RECEIPT',exact:true}).click();
  await game(p).getByRole('region',{name:'Booked payload by leg',exact:true}).getByText('Empty',{exact:true}).waitFor();
 }
 await context.close();context=null;
 p=await persistent();await game(p).waitFor();
 const after=await until(p,x=>x.receipts.length===1);
 assert.deepEqual(after.receipts,departed.receipts);
 assert.equal(after.config,before.config);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({candidate:build.sourceCommit,templateId:trip.templateId,bookedKgByLeg:trip.payloadSlotsKg,
  verdict:'PASS configured same-destination service variant, paid licence/dispatch, exact leg receipt and browser-process reopen'}));
}finally{try{await context?.close();}finally{server.close();await rm(profile,{recursive:true,force:true});}}
