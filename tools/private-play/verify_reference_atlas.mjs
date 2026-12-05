import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {extname,resolve,sep} from 'node:path';
import {chromium} from 'playwright';

const [, , input, outArg]=process.argv;
assert.ok(input&&outArg,'Usage: verify_reference_atlas.mjs <sealed bundle> <evidence output>');
const inputDir=await realpath(input),out=resolve(outArg),profile=await mkdtemp(resolve(tmpdir(),'rail-atlas-'));
await mkdir(out,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css'};
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost'),rel=url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname);
  const f=resolve(inputDir,rel);if(!f.startsWith(inputDir+sep))throw Error('outside bundle');
  res.setHeader('Content-Type',types[extname(f)]??'application/octet-stream');
  res.end(await readFile(f));
 }catch{res.statusCode=404;res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const site='http://127.0.0.1:'+server.address().port+'/';
const open=async()=>chromium.launchPersistentContext(profile,{headless:true,viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce',serviceWorkers:'block'});
let ctx;
const errors=[],external=[];
try{
 ctx=await open();
 await ctx.route('**/*',r=>{if(r.request().url().startsWith(site))return r.continue();external.push(r.request().url());return r.abort();});
 const p=ctx.pages()[0]??await ctx.newPage();
 p.on('pageerror',e=>errors.push(e.message));
 await p.goto(site);
 await p.getByRole('textbox',{name:'Company name',exact:true}).fill('Atlas QA');
 await p.getByRole('combobox',{name:'Country',exact:true}).selectOption('IN');
 await p.getByRole('button',{name:'Select station',exact:true}).click();
 await p.getByRole('button',{name:/Howrah/}).click();
 await p.getByRole('button',{name:'Easy',exact:true}).click();
 await p.getByRole('button',{name:'Select locomotive',exact:true}).click();
 await p.getByRole('heading',{name:'RIVER FINCH',exact:true}).waitFor();
 await p.getByRole('button',{name:'Select locomotive',exact:true}).click();
 const game=p.getByRole('main',{name:'Railway CEO gameplay'});await game.waitFor();
 assert.equal(await game.getByTestId('ui05-marker-trn-01').count(),1);
 const pins=game.locator('[data-destination-station]');
 assert.equal(await pins.count(),0);
 assert.equal(await game.locator('.rc-map-plane circle:not([data-x] circle)').count(),0);
 const cash=await game.locator('.rc-hud-value strong').first().textContent();assert.equal(cash,'₹10,00,000.00');
 await p.waitForFunction(()=>document.querySelectorAll('[data-geographic-backdrop=ready] [data-geographic-tile]').length===80);
 const inspect=()=>p.evaluate(()=>({
  view:document.querySelector('.rc-map-plane > svg')?.getAttribute('viewBox'),
  overviewSegments:(document.querySelector('[data-atlas-overview-tracks]')?.getAttribute('d')?.match(/M/g)??[]).length,
  officialBorders:document.querySelectorAll('[data-atlas-admin]').length,
  tier:document.querySelector('[data-atlas-label-tier]')?.getAttribute('data-atlas-label-tier'),
  labels:[...document.querySelectorAll('[data-atlas-label]')].map(x=>x.textContent),
  typography:[...document.querySelectorAll('[data-atlas-label=city]')].map(x=>({name:x.textContent,x:+x.getAttribute('x'),weight:getComputedStyle(x).fontWeight,anchor:x.getAttribute('text-anchor')})),
  overlap:[...document.querySelectorAll('[data-atlas-label]')].map(e=>e.getBoundingClientRect()).some((r,i,a)=>a.slice(0,i).some(o=>r.left<o.right&&r.right>o.left&&r.top<o.bottom&&r.bottom>o.top)),

 }));
 const wide=await inspect();console.log('Opening map:',wide.labels.join(', '));assert.ok(wide.overviewSegments>=440);assert.equal(wide.officialBorders,0);
 const essentials=['New Delhi','Mumbai','Kolkata','Bengaluru'];
 assert.equal(wide.tier,'national');
 assert.ok(wide.labels.length>=6&&wide.labels.length<=7);
 for(const city of essentials)assert.ok(wide.labels.includes(city),city+' visible from opening map');
 assert.equal(wide.overlap,false);
 assert.ok(wide.typography.every(t=>t.weight==='400'&&t.anchor==='middle'));
 const coords=new Map(JSON.parse(await readFile(new URL('../../private-play/india-atlas-places.json',import.meta.url),'utf8')).map(([,name,lon])=>[name,(lon-80)*100]));
 const assertAnchored=state=>assert.ok(state.typography.every(t=>t.x===coords.get(t.name)),'city labels stay directly aligned to source longitude');
 assertAnchored(wide);
 await p.screenshot({path:resolve(out,'01-india-opening.png')});
 await p.getByRole('button',{name:'Map layers',exact:true}).click();
 const pane=p.getByRole('region',{name:'Map layers',exact:true});
 const toggle=async name=>pane.getByRole('switch',{name,exact:true}).click();
 await toggle('Rail tracks');assert.equal((await inspect()).overviewSegments,0);await toggle('Rail tracks');
 await toggle('Cities and towns');
 assert.equal(await p.locator('[data-atlas-label=city]').count(),0);await toggle('Cities and towns');
 assert.equal(await p.locator('[data-atlas-label=city]').count(),wide.labels.length);
 await p.getByRole('button',{name:'Close map layers'}).click();
 // Dismiss only the one-time welcome via the real train interaction, then
 // start again from Fit India so the following two frames show an open map.
 await game.getByTestId('ui05-marker-trn-01').tap();
 await game.getByRole('button',{name:'Close train list'}).tap();
 await p.getByRole('button',{name:'Fit India',exact:true}).tap();
 assert.equal(await game.getByRole('button',{name:'Find on map',exact:true}).count(),0);
 assert.equal(await game.getByRole('searchbox').count(),0);
 assert.equal(await game.locator('[data-atlas-scale-metres]').count(),0);
 const plus=p.getByRole('button',{name:'Zoom in',exact:true});
 await plus.tap();await plus.tap();
 const zoom=await inspect();assert.notEqual(zoom.view,wide.view);
 assert.equal(zoom.tier,'regional');
 assert.ok(zoom.labels.length>wide.labels.length);
 assert.ok(zoom.labels.some(x=>['Jaipur','Patna','Bhopal','Nagpur'].includes(x)));
 assert.equal(zoom.overlap,false);assertAnchored(zoom);
 await p.screenshot({path:resolve(out,'02-regional-zoom.png')});
 // Pan using the same map surface the player drags, then zoom further
 // over the eastern region (no route or station selection needed).
 const train=game.getByTestId('ui05-marker-trn-01');
 const at=await train.locator('circle').first().boundingBox();
 assert.ok(at);
 const x=at.x+at.width/2,y=at.y+at.height/2;
 await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(221,475,{steps:12});await p.mouse.up();
 await plus.tap();await plus.tap();await plus.tap();
 await p.locator('[data-geographic-backdrop=ready]').waitFor();
 const local=await inspect();
 assert.equal(local.tier,'local');
 assert.ok(local.labels.some(x=>['Dhanbad','Asansol','Jamshedpur','Kharagpur','Bankura','Haldia'].includes(x)),local.labels.join(', '));
 assert.equal(local.overlap,false);assertAnchored(local);
 assert.ok(coords.has('Cuttack')&&!coords.has('Pochinki'));
 assert.equal(await game.locator('.rc-hud-value strong').first().textContent(),cash);
 await p.screenshot({path:resolve(out,'03-local-zoom.png')});
 assert.equal(await pins.count(),0);
 await game.getByTestId('ui05-marker-trn-01').tap();
 const fleet=game.getByRole('complementary',{name:'Train list'});
 await fleet.waitFor();
 assert.ok(await pins.count()>0,'explicit train selection shows its legal destinations');
 await p.screenshot({path:resolve(out,'04-train-selected.png')});
 const target=await pins.evaluateAll(items=>items.map(el=>{
  const hit=el.querySelector('circle').getBoundingClientRect();
  const x=hit.x+hit.width/2,y=hit.y+hit.height/2;
  return {x,y,exposed:el.contains(document.elementFromPoint(x,y))};
 }).find(p=>p.exposed));
 assert.ok(target,'at least one destination must be tappable beside the drawer');
 await p.touchscreen.tap(target.x,target.y);
 const review=game.getByRole('region',{name:'Route and ticket review'});
 const services=game.getByRole('region',{name:'Services to selected destination'});
 const finishSelection=async()=>{
  await review.or(services).first().waitFor();
  if(await services.isVisible())await services.locator('[data-route-template]').first().tap();
  await review.waitFor();
 };
 await finishSelection();
 assert.equal(await pins.count(),1);
 await review.getByRole('button',{name:'Back from route review'}).tap();
 const picker=game.getByRole('region',{name:'Route selection'});
 await picker.waitFor();
 if(await services.isVisible())await services.getByRole('button',{name:'Show all destinations'}).tap();
 assert.ok(await pins.count()>0);
 await p.screenshot({path:resolve(out,'05-route-destinations.png')});
 await picker.getByRole('button',{name:'SUGGEST ROUTE'}).tap();
 await finishSelection();
 assert.equal(await pins.count(),1);
 assert.match(await pins.first().getAttribute('aria-label'),/^Selected destination /);
 await p.screenshot({path:resolve(out,'06-suggested-destination.png')});
 await review.getByRole('button',{name:'Back from route review'}).tap();
 if(await services.isVisible())await services.getByRole('button',{name:'Show all destinations'}).tap();
 await picker.getByRole('button',{name:'CANCEL',exact:true}).tap();
 assert.equal(await pins.count(),0);
 await fleet.getByRole('button',{name:'Close train list'}).tap();
 assert.equal(await pins.count(),0);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 await ctx.close();ctx=undefined;
 ctx=await open();
 const second=ctx.pages()[0]??await ctx.newPage();await second.goto(site);
 await second.getByRole('main',{name:'Railway CEO gameplay'}).waitFor();
 assert.equal(await second.getByTestId('ui05-marker-trn-01').count(),1);
 assert.equal(await second.locator('[data-destination-station]').count(),0);
 assert.equal(await second.locator('.rc-hud-value strong').first().textContent(),cash);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 const build=JSON.parse(await readFile(resolve(inputDir,'build-id.json'),'utf8'));
 await writeFile(resolve(out,'atlas-smoke.json'),JSON.stringify({sourceCommit:build.sourceCommit,wide,zoom,local,cash,errors,external,scope:'Chromium mobile; no reviewed national pack installed'},null,2)+'\n');
}finally{await ctx?.close();await new Promise(r=>server.close(r));await rm(profile,{recursive:true,force:true});}
