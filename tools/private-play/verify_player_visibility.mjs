import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,extname,sep} from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright';

const [, , input, destination, mode='after']=process.argv;
assert.ok(input&&destination&&['before','after'].includes(mode),'Usage: verify_player_visibility.mjs <private bundle> <evidence dir> [before|after]');
const dist=await realpath(input),out=resolve(destination);
await mkdir(out,{recursive:true});
const build=JSON.parse(await readFile(resolve(dist,'build-id.json'),'utf8'));
const profile=await mkdtemp(resolve(tmpdir(),'rc-visible-'));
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
async function create(page){
 await page.getByRole('textbox',{name:'Company name',exact:true}).fill('Visibility QA');
 await page.getByRole('combobox',{name:'Country',exact:true}).selectOption('IN');
 await page.getByRole('button',{name:'Select station',exact:true}).click();
 await page.getByRole('button',{name:/Howrah/}).click();
 await page.getByRole('button',{name:'Easy',exact:true}).click();
 await page.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await page.getByRole('heading',{name:'RIVER FINCH',exact:true}).waitFor();
 await page.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await game(page).waitFor();
}
const nav=(p,name)=>game(p).getByRole('navigation',{name:'Game navigation'}).getByRole('button',{name,exact:true});
async function activateNav(p){
 if(await nav(p,'FINANCE').isVisible())return;
 await game(p).getByTestId('ui05-marker-trn-01').click();
 const close=game(p).getByRole('button',{name:'Close train list',exact:true});
 if(await close.isVisible())await close.click();
 await nav(p,'FINANCE').waitFor();
}
async function shot(p,label){
 await p.screenshot({path:resolve(out,mode+'-'+label+'.png'),animations:'disabled'});
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'horizontal overflow '+label);
 evidence.push(label);
}
try{
 let p=await openPage();await create(p);await activateNav(p);await shot(p,'01-game-map');
 await nav(p,'FINANCE').click();
 if(mode==='before'){
  const overlay=p.getByRole('dialog',{name:'MARKETING'});
  await overlay.getByText('General reputation campaign',{exact:true}).waitFor();
  await shot(p,'02-finance-opened-preview');
  await overlay.getByRole('button',{name:'Stock Exchange',exact:true}).click();
  await p.getByText('SCREEN PREVIEW · NO TRANSACTIONS',{exact:true}).waitFor();
  await shot(p,'03-stock-preview');
 }else{
  await p.getByRole('heading',{name:'Company & finance',exact:true}).waitFor();
  const tabs=p.getByRole('navigation',{name:'Financial sections'});
  await tabs.getByRole('button',{name:'Bank',exact:true}).click();
  await p.getByRole('heading',{name:'Banking & liabilities',exact:true}).waitFor();
  await shot(p,'02-live-bank');
  await tabs.getByRole('button',{name:'Company',exact:true}).click();
  await p.getByRole('heading',{name:'Company value',exact:true}).waitFor();
  await shot(p,'03-company-live');
  await p.getByRole('button',{name:'Back',exact:true}).click();
  await activateNav(p);
  await nav(p,'FUEL/SPOT').click();
  const regional=p.getByRole('region',{name:'Regional contracts',exact:true});
  await regional.getByLabel('Regional contract quantity (L)',{exact:true}).fill('1');
  await regional.getByRole('button',{name:'REVIEW REGIONAL CONTRACT',exact:true}).click();
  const confirm=p.getByRole('region',{name:'Confirm energy transaction',exact:true});
  await confirm.getByText('Exact debit',{exact:true}).waitFor();
  await shot(p,'04-regional-real-review');
  await confirm.getByRole('button',{name:'CONFIRM TRANSACTION',exact:true}).click();
  await regional.getByText(/remaining/).first().waitFor();
  await p.getByText('Saved: Lock regional price for 1 L',{exact:true}).waitFor();
  await shot(p,'05-saved-supplier-contract');
  await context.close();context=null;
  p=await openPage();await game(p).waitFor();await activateNav(p);
  await nav(p,'FUEL/SPOT').click();
  const restoredContract=p.getByRole('region',{name:'Regional contracts',exact:true}).getByText(/remaining/).first();
  await restoredContract.waitFor();
  await restoredContract.scrollIntoViewIfNeeded();
  await shot(p,'06-contract-after-browser-restart');
  if(process.env.RAILWAY_VISIBILITY_PARTIAL_DRAW==='1'){
   const contractRegion=p.getByRole('region',{name:'Regional contracts',exact:true});
   const qty=contractRegion.getByRole('textbox',{name:/Draw quantity from .+ \(L\)/});
   const locked=(await contractRegion.getByText(/Locked price for full contract/).innerText()).match(/₹([0-9,]+)\.([0-9]{2})/);
   assert.ok(locked,'locked total is rendered');
   const total=BigInt(locked[1].replaceAll(',',''))*100n+BigInt(locked[2]);
   const expected=total/2n; // cumulative contract allocation, not spot-price ceiling
   const label='₹'+(expected/100n).toLocaleString('en-IN')+'.'+String(expected%100n).padStart(2,'0');
   assert.equal(await qty.isEnabled(),false,'a contract cannot draw before lead time');
   await p.waitForFunction(()=>{
    const field=[...document.querySelectorAll('[aria-label="Regional contracts"] label')].find(x=>x.textContent?.includes('Draw quantity from'));
    return !!field?.querySelector('input')&&!field.querySelector('input').disabled;
   },undefined,{timeout:100000});
   await qty.fill('0.5');
   await contractRegion.getByRole('button',{name:'REVIEW CONTRACT DRAW',exact:true}).click();
   const draw=p.getByRole('region',{name:'Confirm energy transaction',exact:true});
   await draw.getByText(label,{exact:true}).waitFor();
   await shot(p,'06a-regional-partial-draw-exact-debit');
   await draw.getByRole('button',{name:'CONFIRM TRANSACTION',exact:true}).click();
   await contractRegion.getByText(/0\.5 L remaining/).waitFor();
   await p.getByText(/Saved: Draw 0\.5 L from/).waitFor();
   await shot(p,'06b-partial-draw-posted');
  }
  await p.getByRole('button',{name:'Spot',exact:true}).click();
  const feeder=p.getByRole('region',{name:'Shared feeder meter',exact:true});
  await feeder.getByText('Capacity',{exact:true}).waitFor();
  await shot(p,'07-shared-feeder');
  await p.getByRole('button',{name:'Close spot market',exact:true}).click();
  await nav(p,'TIMETABLE').click();
  let panel=p.getByRole('dialog',{name:'TIMETABLE',exact:true});
  await panel.getByText('Saved timetables',{exact:true}).waitFor();
  await shot(p,'08-timetable');
  await panel.getByRole('button',{name:'Industry',exact:true}).click();
  await panel.getByRole('region',{name:'Industrial stock',exact:true}).waitFor();
  await shot(p,'09-industry');
  await panel.getByRole('button',{name:'Close timetable',exact:true}).click();
  await nav(p,'SERVICE').click();
  panel=p.getByRole('dialog',{name:'SERVICE',exact:true});
  await panel.getByText('Wear',{exact:true}).first().waitFor();
  await shot(p,'10-service-stock');
  await panel.getByRole('button',{name:'MODIFICATIONS',exact:true}).click();
  await panel.getByText(/Wear liner:|No refit is available/).waitFor();
  await shot(p,'11-service-refit');
  await panel.getByRole('button',{name:'Close service',exact:true}).click();
  await nav(p,'CHECKLIST').click();
  panel=p.getByRole('dialog',{name:'Checklist',exact:true});
  await panel.getByText('Unfinished tasks',{exact:true}).waitFor();
  await shot(p,'12-progression');
  await panel.getByRole('button',{name:'Close checklist',exact:true}).click();
  await game(p).getByRole('button',{name:'Game settings',exact:true}).click();
  panel=p.getByRole('dialog',{name:'SETTINGS',exact:true});
  const rules=panel.getByRole('region',{name:'Build and company rules',exact:true});
  await rules.getByText(new RegExp(build.sourceCommit.slice(0,12))).waitFor();
  await shot(p,'13-package-identity');
 }
 assert.deepEqual(errors,[]);
 await writeFile(resolve(out,mode+'-screen-results.json'),JSON.stringify({sourceCommit:build.sourceCommit,mode,observedScreens:evidence,mobileViewport:[390,844],platform:'Chromium with mobile viewport; not physical Android',pageErrors:errors},null,2)+'\n');
 console.log(JSON.stringify({sourceCommit:build.sourceCommit,mode,evidence}));
}finally{try{await context?.close();}finally{server.close();await rm(profile,{recursive:true,force:true});}}
