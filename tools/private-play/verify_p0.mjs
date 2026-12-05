import assert from 'node:assert/strict';
import {readFile,realpath,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,extname,sep} from 'node:path';
import {createServer} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';

const [baseline,candidate]=await Promise.all(process.argv.slice(2,4).map(p=>realpath(p)));
assert.ok(baseline&&candidate&&baseline!==candidate,'Usage: verify_p0.mjs <baseline bundle> <candidate bundle>');
const oldBuild=JSON.parse(await readFile(resolve(baseline,'build-id.json'),'utf8'));
const newBuild=JSON.parse(await readFile(resolve(candidate,'build-id.json'),'utf8'));
assert.equal(oldBuild.sourceCommit,'7b67dd1c3a7213d1348c0b208e59ed4712f3b490');
assert.notEqual(newBuild.sourceCommit,oldBuild.sourceCommit);
const profile=await mkdtemp(resolve(tmpdir(),'rcep0-playwright-'));
let dir=baseline,context;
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
const cash=p=>game(p).locator('.rc-hud-value strong').first().textContent();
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
       receipts:s.state.receipts.map(r=>({tripId:r.tripId,atSimS:r.atSimS})),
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
 await p.getByRole('textbox',{name:'Company name',exact:true}).fill('P0 Mumbai save');
 await p.getByRole('combobox',{name:'Country',exact:true}).selectOption('IN');
 await p.getByRole('button',{name:'Select station',exact:true}).click();
 await p.getByRole('button',{name:/Mumbai/}).click();
 await p.getByRole('button',{name:'Realism',exact:true}).click();
 await p.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await p.getByRole('button',{name:'Next locomotive',exact:true}).click();
 await p.getByRole('heading',{name:'COPPER SKYLARK',exact:true}).waitFor();
 await p.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await game(p).waitFor();
 const before=await until(p,x=>x.speed===180);
 assert.equal(await cash(p),'₹10,00,000.00');
 assert.equal(before.receipts.length,0);
 await context.close();context=null;dir=candidate;
 p=await persistent();
 await game(p).waitFor();
 const reloaded=await until(p,x=>x.sim>=before.sim);
 assert.equal(reloaded.config,before.config);assert.equal(reloaded.choice,before.choice);
 assert.deepEqual(reloaded.equity,before.equity);assert.equal(await cash(p),'₹10,00,000.00');
 await game(p).getByTestId('ui05-marker-trn-01').click();
 await game(p).getByRole('button',{name:'Close train list'}).click();
 await game(p).getByRole('button',{name:'COMPANY',exact:true}).click();
 const issue=p.getByRole('button',{name:'Preview IPO share issue',exact:true});
 await issue.waitFor();
 assert.ok(await issue.isDisabled());
 await p.getByText('IPO approval policy is not configured for this save.',{exact:true}).waitFor();
 await p.getByRole('button',{name:'Back',exact:true}).click();
 const g=game(p);
 const marker=g.getByTestId('ui05-marker-trn-01');
 await marker.click();
 await g.getByRole('button',{name:'CREATE NEW ROUTE'}).click();
 const picker=g.getByRole('region',{name:'Route selection'});
 await picker.getByText('Choose a destination by name').click();
 await picker.getByRole('button',{name:/Pune Junction/}).click();
 await g.getByRole('button',{name:'REVIEW TICKET',exact:true}).click();
 const review=g.getByRole('region',{name:'Route and ticket review'});
 await review.getByRole('button',{name:'PREPARE DEPARTURE',exact:true}).click();
 const click=performance.now();
 await review.getByRole('button',{name:'DEPART',exact:true}).click();
 await g.getByRole('region',{name:'Departure summary'}).waitFor();
 await g.getByRole('button',{name:'Close departure summary'}).click();
 const departed=await until(p,x=>x.receipts.length===1);
 const trip=departed.receipts[0];
 assert.equal(departed.closure.length,0);
 const origin=await marker.evaluate(n=>[n.getAttribute('data-x'),n.getAttribute('data-y')]);
 await p.waitForFunction(([x,y])=>{const n=document.querySelector('[data-testid="ui05-marker-trn-01"]');return n&&(n.getAttribute('data-x')!==x||n.getAttribute('data-y')!==y);},origin,{timeout:15000});
 const firstMovementMs=Math.round(performance.now()-click);
 // Remain in an actual full-page submenu while two foreground intervals elapse.
 await g.getByRole('button',{name:'COMPANY',exact:true}).click();
 await p.getByRole('heading',{name:'Company & finance'}).waitFor();
 const entered=await saved(p);
 const menu=await until(p,x=>x.revision>=entered.revision+2&&x.sim>=entered.sim+1000,20000);
 assert.ok(menu.sim>entered.sim&&menu.watermark>entered.watermark);
 assert.equal(menu.receipts.length,1);
 await context.close();context=null;
 p=await persistent();
 await game(p).waitFor();
 const arrival=await until(p,x=>x.closure.length===1,45000);
 const observedArrivalMs=Math.round(performance.now()-click);
 const [closure]=arrival.closure;
 assert.equal(closure.tripId,trip.tripId);
 assert.equal(closure.distanceM,192000);
 assert.equal(closure.nodeId,'n-pune');
 const expectedSimS=JSON.parse(before.choice).starterModelId==='rc-ep-01'?6056:6329;
 assert.equal(closure.arrivalSimS-trip.atSimS,expectedSimS);
 assert.deepEqual(arrival.settlements,[trip.tripId]);assert.deepEqual(arrival.financeActions,[trip.tripId]);
 await p.reload();await game(p).waitFor();
 const restarted=await until(p,x=>x.sim>=arrival.sim);
 assert.deepEqual(restarted.closure,arrival.closure);assert.deepEqual(restarted.settlements,arrival.settlements);assert.deepEqual(restarted.financeActions,arrival.financeActions);
 assert.equal(restarted.config,before.config);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({baseline:oldBuild.sourceCommit,candidate:newBuild.sourceCommit,mode:'Realism',starter:JSON.parse(before.choice).starterModelId,
   baselineCashMinor:'100000000',configurationSha256:before.config,firstMovementMs,observedArrivalMs,simSeconds:closure.arrivalSimS-trip.atSimS,
   menuAdvancedSimSeconds:menu.sim-entered.sim,menuCommits:menu.revision-entered.revision,distanceM:closure.distanceM,settlements:arrival.settlements.length,settlementPostings:arrival.financeActions.length,
   verdict:'PASS same-installation baseline save, IPO gate, menu progression, Mumbai–Pune movement, browser-process restart and exactly-once terminal settlement'},null,2));
}finally{try{await context?.close();}finally{server.close();await rm(profile,{recursive:true,force:true});}}
