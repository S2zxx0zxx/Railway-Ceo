import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,mkdtemp,readFile,realpath,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {extname,resolve,sep} from 'node:path';
import {chromium} from 'playwright';

assert.equal(process.argv.length,5,'Usage: verify_finance_visibility.mjs <baseline> <candidate> <evidence>');
const [baseline,candidate]=await Promise.all(process.argv.slice(2,4).map(realpathPath=>realpath(realpathPath)));
assert.notEqual(baseline,candidate);
const evidence=resolve(process.argv[4]);
await mkdir(evidence,{recursive:true});
const profiles=await mkdtemp(resolve(tmpdir(),'railway-finance-qa-'));
const errors=[], readBuild=async dir=>JSON.parse(await readFile(resolve(dir,'build-id.json'),'utf8'));
const [beforeBuild,afterBuild]=await Promise.all([readBuild(baseline),readBuild(candidate)]);
assert.ok(beforeBuild.privatePlay&&afterBuild.privatePlay);
const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json','.webp':'image/webp','.png':'image/png','.webmanifest':'application/manifest+json'};
async function serve(dir){
 const server=createServer(async(req,res)=>{
  try{
   const route=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
   const file=resolve(dir,route==='/'?'index.html':'.'+route);
   if(!file.startsWith(dir+sep)||!(await stat(file)).isFile())throw Error('unavailable');
   const body=await readFile(file);
   res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream','Cache-Control':'no-store'}).end(body);
  }catch{if(!res.headersSent)res.writeHead(404);res.end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 return {url:'http://127.0.0.1:'+server.address().port+'/',close:()=>server.close()};
}
async function open(profile,url){
 const context=await chromium.launchPersistentContext(resolve(profiles,profile),{headless:true,viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce',serviceWorkers:'block'});
 const page=context.pages()[0]??await context.newPage();
 page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(url);
 return {context,page};
}
const game=p=>p.getByRole('main',{name:'Railway CEO gameplay'});
const screen=(p,name)=>p.screenshot({path:resolve(evidence,name+'.png'),fullPage:false});
async function createCompany(p){
 await p.getByRole('textbox',{name:'Company name',exact:true}).fill('Finance QA Company');
 await p.getByRole('combobox',{name:'Country',exact:true}).selectOption('IN');
 await p.getByRole('button',{name:'Select station',exact:true}).click();
 await p.getByRole('button',{name:/Mumbai/}).click();
 await p.getByRole('button',{name:'Easy',exact:true}).click();
 await p.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await p.getByRole('heading',{name:'RIVER FINCH',exact:true}).waitFor();
 await p.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await game(p).waitFor();
 await game(p).getByTestId('ui05-marker-trn-01').click();
 await game(p).getByRole('button',{name:'Close train list'}).click();
}
const finance=p=>game(p).getByRole('button',{name:'FINANCE',exact:true}).click();
async function savedLoans(page){
 // Read only this deliberately created disposable browser test company's rows.
 return page.evaluate(()=>new Promise((resolve,reject)=>{
  const q=indexedDB.open('railway-private-india-v1');
  q.onerror=()=>reject(q.error);
  q.onsuccess=()=>{
   const db=q.result,r=db.transaction('slots').objectStore('slots').getAll();
   r.onerror=()=>{db.close();reject(r.error);};
   r.onsuccess=()=>{
    db.close();
    try{
     const slot=r.result.find(x=>x.key.endsWith(':active'));
     const state=JSON.parse(slot.seal.payload).snapshot.state;
     resolve(state.accounting.transactions.filter(x=>x.action.type==='borrow').map(x=>({principalMinor:x.action.principalMinor,offerId:x.action.offerId,commandId:x.commandId})));
    }catch(e){reject(e);}
   };
  };
 }));
}
const oldServer=await serve(baseline),newServer=await serve(candidate);
let context;
try{
 let a=await open('before',oldServer.url); context=a.context;
 await createCompany(a.page);
 await finance(a.page);
 await a.page.getByRole('button',{name:'Stock Exchange',exact:true}).click();
 await a.page.getByText('Share prices, listings and trades are not enabled here.',{exact:true}).waitFor();
 await screen(a.page,'01-finance-before-stock-preview');
 await context.close();context=undefined;
 a=await open('after',newServer.url);context=a.context;
 let p=a.page;
 await createCompany(p);
 await finance(p);
 await p.getByRole('heading',{name:'Finance',exact:true}).waitFor();
 await p.getByRole('heading',{name:'Transactions',exact:true}).waitFor();
 const historyFilters=p.getByRole('group',{name:'Transaction filters'});
 await historyFilters.getByRole('button',{name:'Income',exact:true}).click();
 assert.equal(await p.locator('.rf-transaction[data-cash-direction="out"]').count(),0);
 await historyFilters.getByRole('button',{name:'Expenses',exact:true}).click();
 assert.equal(await p.locator('.rf-transaction[data-cash-direction="in"]').count(),0);
 await historyFilters.getByRole('button',{name:'All',exact:true}).click();
 assert.equal((await savedLoans(p)).length,0);
 await screen(p,'02-finance-actual-summary');
 await p.getByRole('button',{name:'Exchange',exact:true}).click();
 await p.getByRole('navigation',{name:'Finance tools'}).getByRole('button',{name:/IPO review/}).click();
 await p.getByRole('heading',{name:'IPO review',exact:true}).waitFor();
 assert.ok(await p.getByRole('button',{name:'Preview IPO share issue',exact:true}).isDisabled());
 await p.getByText('The company has not reached the approved minimum operating age.',{exact:true}).scrollIntoViewIfNeeded();
 await screen(p,'03-finance-actual-ipo-gate');
 await p.getByRole('button',{name:'Bank',exact:true}).click();
 await p.getByRole('navigation',{name:'Finance tools'}).getByRole('button',{name:/Credit rating/}).click();
 await p.getByRole('heading',{name:'Game credit risk',exact:true}).scrollIntoViewIfNeeded();
 await p.getByText('Not enough operating history for a score.',{exact:true}).waitFor();
 await screen(p,'04-finance-game-credit');
 await p.getByRole('navigation',{name:'Financial sections'}).getByRole('button',{name:'Bank',exact:true}).click();
 await p.getByRole('navigation',{name:'Finance tools'}).getByRole('button',{name:'Loan offers',exact:true}).click();
 const offer=p.locator('.rf-sub').filter({hasText:/sim-bank-of-bharat · bharat-rail-term-loan/});
 await offer.getByRole('button',{name:'Select offer',exact:true}).click();
 const preview=p.getByRole('button',{name:'Preview ordinary loan',exact:true});
 await preview.click();
 const confirm=p.getByRole('region',{name:'Confirm financial action',exact:true});
 await confirm.waitFor();
 assert.equal(await p.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Confirm financial action');
 assert.equal((await savedLoans(p)).length,0,'review never posts a loan');
 await screen(p,'05-finance-reviewed-bank-loan');
 await confirm.getByRole('button',{name:'Confirm financial commit',exact:true}).click();
 await p.getByText('Committed: borrow-offer',{exact:true}).waitFor();
 const posted=await savedLoans(p);
 assert.equal(posted.length,1);
 assert.equal(posted[0].offerId,'bharat-rail-term-loan');
 assert.equal(posted[0].principalMinor,'50000000');
 await p.getByRole('navigation',{name:'Financial sections'}).getByRole('button',{name:'Bank',exact:true}).click();
 await p.getByRole('navigation',{name:'Finance tools'}).getByRole('button',{name:'Repay loans',exact:true}).click();
 await p.getByRole('heading',{name:'Outstanding loans',exact:true}).scrollIntoViewIfNeeded();
 await screen(p,'06-finance-posted-loan');
 await context.close();context=undefined;
 a=await open('after',newServer.url);context=a.context;p=a.page;
 await game(p).waitFor();
 assert.deepEqual(await savedLoans(p),posted,'posted lender operation survives browser process restart');
 // Before the first trip, the returning tutorial can still open on the map.
 // Dismiss it with the supported starter flow; do not mutate persisted state.
 const financeNav=game(p).getByRole('button',{name:'FINANCE',exact:true});
 if(!await financeNav.isVisible()){
  await game(p).getByTestId('ui05-marker-trn-01').click();
  await game(p).getByRole('button',{name:'Close train list'}).click();
 }
 await finance(p);
 await p.getByRole('heading',{name:'Transactions',exact:true}).waitFor();
 await p.getByText('Search and filter by account',{exact:true}).click();
 const search=p.getByRole('textbox',{name:'Search',exact:true});
 await search.fill(posted[0].commandId);
 await p.getByText('1 entry',{exact:true}).waitFor();
 await screen(p,'07-finance-posted-journal-after-restart');
 assert.deepEqual(errors,[]);
 const result={before:beforeBuild.sourceCommit,after:afterBuild.sourceCommit,screenCount:7,verdict:'PASS: finance now reaches actual summary, bank, credit, IPO gate and journal; loan review does not post; confirmed loan posts once and survives restart',loan:posted[0],untested:'A newly opened company is not eligible; no positive IPO issue, secondary trade or dividend committed in this browser run.'};
 await writeFile(resolve(evidence,'finance.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result));
}finally{
 await context?.close().catch(()=>{});
 oldServer.close();newServer.close();
 await rm(profiles,{recursive:true,force:true});
}
