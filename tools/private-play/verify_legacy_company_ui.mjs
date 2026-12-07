import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,mkdtemp,readFile,realpath,rm,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {chromium} from 'playwright';

assert.equal(process.argv.length,5,'Usage: verify_legacy_company_ui.mjs <old APK web assets> <new sealed private bundle> <screenshots>');
const old=await realpath(process.argv[2]),next=await realpath(process.argv[3]),out=resolve(process.argv[4]);
await mkdir(out,{recursive:true});
const build=JSON.parse(await readFile(resolve(next,'build-id.json'),'utf8'));
let active=old,context;
const profile=await mkdtemp(resolve(tmpdir(),'railway-dual-company-'));
const types={'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost'), part=decodeURIComponent(url.pathname), root=active;
  const file=resolve(root,part==='/'?'index.html':'.'+part);
  if(!file.startsWith(root+sep)||!(await stat(file)).isFile())throw Error('Unknown asset');
  const body=await readFile(file);
  res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'});
  res.end(body);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const address=`http://127.0.0.1:${server.address().port}/`;
const open=async()=>{
 context=await chromium.launchPersistentContext(profile,{headless:true,viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block',reducedMotion:'reduce'});
 const page=context.pages()[0]??await context.newPage();
 await page.goto(address);
 return page;
};
const game=p=>p.getByRole('main',{name:'Railway CEO gameplay'});
const getOriginalChoice=p=>p.evaluate(()=>localStorage.getItem('railway_private_choice_v1'));
const readSave=p=>p.evaluate(()=>new Promise((resolve,reject)=>{
 const q=indexedDB.open('railway-private-india-v1');
 q.onerror=()=>reject(q.error);q.onsuccess=()=>{
  const db=q.result;
  const r=db.transaction('slots').objectStore('slots').getAll();
  r.onerror=()=>{db.close();reject(r.error);};r.onsuccess=()=>{
   db.close();
   const row=r.result.find(x=>x.key.endsWith(':active'));
   if(!row){resolve(null);return;}
   const payload=JSON.parse(row.seal.payload),s=payload.snapshot;
   resolve({config:payload.configurationSha256,companyId:payload.companyId,paidReceiptCount:s.state.receipts.length});
  };
 };
}));
const settings=p=>p.getByRole('button',{name:'Game settings',exact:true});
const rules=p=>p.getByRole('region',{name:'Build and company rules'});
try{
 let p=await open();
 await p.getByRole('textbox',{name:'Company name',exact:true}).fill('Legacy Evidence');
 await p.getByRole('combobox',{name:'Country',exact:true}).selectOption('IN');
 await p.getByRole('button',{name:'Select station',exact:true}).click();
 await p.getByRole('button',{name:/Howrah/}).click();
 await p.getByRole('button',{name:'Easy',exact:true}).click();
 await p.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await p.getByRole('heading',{name:'RIVER FINCH',exact:true}).waitFor();
 await p.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await game(p).waitFor({timeout:35000});
 if(process.env.RAILWAY_LEGACY_PAID_PROBE==='1'){
  await p.getByTestId('ui05-marker-trn-01').click({timeout:35000});
  await game(p).getByRole('button',{name:/CREATE NEW ROUTE/}).click();
  const picker=game(p).getByRole('region',{name:'Route selection'});
  await picker.getByRole('button',{name:/SUGGEST ROUTE/}).click();
  const ticket=game(p).getByRole('region',{name:'Route and ticket review'});
  const reviewButton=game(p).getByRole('button',{name:'REVIEW TICKET',exact:true});
  const alternatives=game(p).getByRole('region',{name:'Services to selected destination'});
  await ticket.or(reviewButton).or(alternatives).first().waitFor({timeout:35000});
  if(await alternatives.isVisible())await alternatives.locator('[data-route-template]').first().click();
  if(await reviewButton.isVisible())await reviewButton.click();
  await ticket.getByRole('button',{name:/^(PREPARE DEPARTURE|PREVIEW ROUTE LICENCE)$/}).click({timeout:35000});
  const licence=ticket.getByRole('button',{name:'CONFIRM LICENCE',exact:true});
  const depart=ticket.getByRole('button',{name:'DEPART',exact:true});
  await licence.or(depart).first().waitFor({timeout:35000});
  if(await licence.isVisible())await licence.click();
  await depart.click({timeout:35000});
  const receipt=game(p).getByRole('region',{name:'Departure summary'});
  await receipt.waitFor({timeout:35000});
  await p.screenshot({path:`${out}/legacy-paid-dispatch-before.png`,animations:'disabled'});
  await game(p).getByRole('button',{name:'Close departure summary'}).click();
 }
 await settings(p).click();
 await p.screenshot({path:`${out}/legacy-settings-before.png`,animations:'disabled'});
 const originalChoice=await getOriginalChoice(p);
 assert.ok(originalChoice);
 if(process.env.RAILWAY_LEGACY_EXPECT_NETWORK!==undefined){
  assert.equal(JSON.parse(originalChoice).playableNetworkRevision??'',process.env.RAILWAY_LEGACY_EXPECT_NETWORK);
 }else assert.equal(JSON.parse(originalChoice).supplierImportRevision,undefined);
 const original=await readSave(p);
 assert.ok(original);
 if(process.env.RAILWAY_LEGACY_PAID_PROBE==='1')assert.equal(original.paidReceiptCount,1,'old build must have a stored paid dispatch');
 await context.close();context=undefined;

 active=next;
 p=await open();
 await game(p).waitFor({timeout:35000});
 await settings(p).click();
 await rules(p).getByText(build.sourceCommit,{exact:true}).waitFor({timeout:15000});
 await rules(p).getByText('This save keeps its original rules.',{exact:false}).waitFor();
 assert.equal(await getOriginalChoice(p),originalChoice);
 assert.deepEqual(await readSave(p),original);
 await p.screenshot({path:`${out}/legacy-settings-after.png`,animations:'disabled'});
 await rules(p).getByText('Compare saved and current rules',{exact:true}).click();
 await rules(p).getByText('Independent supplier calendars',{exact:true}).waitFor();
 await rules(p).getByText('Compare saved and current rules',{exact:true}).click();
 await rules(p).getByRole('button',{name:'Review starting a separate company',exact:true}).click();
 const review=p.getByRole('form',{name:'Review separate company'});
 const create=review.getByRole('button',{name:'Create and open separate company',exact:true});
 assert.equal(await create.isDisabled(),true,'must review explicit creation before proceeding');
 await review.getByRole('textbox',{name:'Separate company name'}).fill('Current Rules Evidence');
 assert.equal(await create.isDisabled(),true,'name alone cannot consent');
 await review.getByRole('checkbox').check();
 await p.screenshot({path:`${out}/review-separate-company.png`,animations:'disabled'});
 await Promise.all([p.waitForEvent('framenavigated'),create.click()]);
 await game(p).waitFor({timeout:35000});
 assert.equal(await getOriginalChoice(p),originalChoice);
 assert.deepEqual(await readSave(p),original);
 await settings(p).click();
 await rules(p).getByRole('button',{name:'Return to original company',exact:true}).waitFor();
 await rules(p).getByText(/^(\d+) \/ \1$/).waitFor();
 await p.screenshot({path:`${out}/current-rules-separate-company.png`,animations:'disabled'});
 await context.close(); context=undefined;

 p=await open();
 await game(p).waitFor({timeout:35000});
 await settings(p).click();
 await rules(p).getByRole('button',{name:'Return to original company',exact:true}).waitFor();
 await Promise.all([p.waitForEvent('framenavigated'),rules(p).getByRole('button',{name:'Return to original company',exact:true}).click()]);
 await game(p).waitFor({timeout:35000});
 await settings(p).click();
 await rules(p).getByRole('button',{name:'Open separate company',exact:true}).waitFor();
 assert.equal(await getOriginalChoice(p),originalChoice);
 assert.deepEqual(await readSave(p),original);
 await p.screenshot({path:`${out}/original-company-returned-after-restart.png`,animations:'disabled'});
 console.log(JSON.stringify({sourceCommit:build.sourceCommit,configuration:original.config,originalDispatchReceipts:original.paidReceiptCount,verdict:'PASS real prior APK web payload upgraded on one origin; original recipe, identity and receipt counts unchanged; isolated current rules and profile selection persist across process restart'}));
}finally{await context?.close();await new Promise(r=>server.close(r));await rm(profile,{force:true,recursive:true});}
