import {createRoutingClient} from '../../../src/worker/rail-routing-bridge';
import {RoutingPreviewAdapter} from '../../../src/rail/routing/preview-adapter';
import {c11Fixture} from '../../../tests/fixtures/railway-c11';
async function run(){
 const f=await c11Fixture(),a=new RoutingPreviewAdapter(createRoutingClient(30000));a.activate(f.graph,f.catalog,f.policy);
 try{
  const p=await a.preview(f.draft);
  if(JSON.stringify(p.routes.map(r=>r.route.edgeIds))!==JSON.stringify([['ab','bd'],['ac','cd']]))throw Error('distance alternatives');
  const s={previewSha256:p.previewSha256,index:1},q=await a.issue(s,f.issuance);
  const current={quoteSha256:q.quoteSha256,trainId:'test-train',stateVersion:3,simTimeS:10,configurationSha256:'b'.repeat(64)};
  await a.validate(s,q,current);
  const old=a.preview(f.draft).then(()=>false,e=>String(e).includes('superseded'));
  const latest=await a.preview({...f.draft,objective:'time'});if(!await old)throw Error('supersession failed');
  if(JSON.stringify(latest.routes.map(r=>r.route.edgeIds))!==JSON.stringify([['ac','cd'],['ab','bd']]))throw Error('time alternatives');
  let stale=false;try{await a.issue(s,f.issuance);}catch{stale=true;}if(!stale)throw Error('stale preview accepted');
  document.body.textContent=JSON.stringify({ok:true,syntheticOnly:true,routeCount:p.routes.length,quoteSha256:q.quoteSha256,stale,superseded:true});document.body.dataset.phase='pass';
 }finally{a.dispose();}
}
void run().catch(e=>{document.body.textContent=JSON.stringify({ok:false,error:String(e)});document.body.dataset.phase='fail';});
