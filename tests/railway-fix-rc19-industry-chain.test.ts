import {describe,it,expect} from 'vitest';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {applyIndustryEvent,decodeIndustryBook,industryAvailable,industryPolicy,inspectIndustry} from '../src/rail/economy/industry-chain';

const clone=<T>(t:T):T=>JSON.parse(JSON.stringify(t));
const seed=20261203;
describe('authoritative Dhanbad–Tatanagar–Bilaspur chain',()=>{
 it('backs period production with received material and does not reuse a held shipment',()=>{
  const p=industryPolicy({schemaVersion:1,periodS:10,mineWarehouseKg:200,mineOpeningKg:100,mineKgPerPeriod:20,
   plantInputCapKg:100,plantOutputCapKg:200,batchesPerPeriod:2,mineralPerBatchKg:25,steelPerBatchKg:20});
  let b=decodeIndustryBook({schemaVersion:1,entries:[]},p);
  b=applyIndustryEvent(b,p,{kind:'reserve',tripId:'mine-train',atSimS:0,material:'mineral',kg:75});
  expect(industryAvailable(b,p,0,'mineral')).toBe(25);
  expect(industryAvailable(b,p,40,'steel')).toBe(0);
  expect(()=>applyIndustryEvent(b,p,{kind:'reserve',tripId:'overclaim',atSimS:0,material:'mineral',kg:26})).toThrow('insufficient');
  b=applyIndustryEvent(b,p,{kind:'settle',tripId:'mine-train',atSimS:40,deliveredKg:50,returnUndelivered:false});
  expect(industryAvailable(b,p,40,'steel')).toBe(0);
  expect(industryAvailable(b,p,50,'steel')).toBe(40);
  expect(inspectIndustry(b,p,50)).toMatchObject({processedMineralKg:'50',producedSteelKg:'40',plantWasteKg:'10',inTransitLossKg:'25'});
  expect(inspectIndustry(decodeIndustryBook(clone(b),p),p,50)).toEqual(inspectIndustry(b,p,50));
 });
 it('uses the real game locomotive, atomic holds, delivery, production, and shipped steel across reload',async()=>{
  const s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Actual industrial chain',difficulty:'easy',baseStationId:'s-hwh',starterModelId:'rc-dp-01',economyStart:undefined,seed});
  try{
   let a=await s.runtime.initialize(0,seed,s.opening);
   const sum=()=>a.snapshot().checksum,trainId='industrial-aurochs',coal='dhn-tata-coal--rc-fl-01',steel='tata-bsp-steel--rc-fl-01';
   await a.finance({commandId:'buy-line',action:{type:'buy-train',trainId,modelId:'rc-fl-01',yardId:'yard-dhn-main'}},sum());
   await a.fleetCommand({commandId:'open-dhn-yard',action:'unpark',trainId,yardId:null},sum());
   async function assign(templateId:string,index:number){
    const m=await a.inspectManagement(),t=m.templates.find(x=>x.id===templateId)!;
    let reg=m.licensedRoutes!;
    const prior=reg.assignments.find(x=>x.trainId===trainId);
    if(prior){
      const line=reg.routes.find(x=>x.routeId===prior.routeId)!;
      await a.licensedRoute({eventId:'industrial-unassign-'+index,type:'unassign',routeId:line.routeId,routeVersion:line.version,expectedRouteRevision:reg.revision,trainId},sum());
      reg=(await a.inspectManagement()).licensedRoutes!;
    }
    await a.licensedRoute({eventId:'industrial-create-'+index,type:'create',templateId,expectedRouteRevision:reg.revision,name:'Industry leg '+index,color:'#453522'},sum());
    reg=(await a.inspectManagement()).licensedRoutes!;
    const route=reg.routes.find(x=>x.routeId===t.route.id)!;
    await a.licensedRoute({eventId:'industrial-assign-'+index,type:'assign',routeId:route.routeId,routeVersion:route.version,expectedRouteRevision:reg.revision,trainId},sum());
    for(const requirement of t.requirements.filter(x=>x.unit==='mL')){
      const entry=(await a.inspectFinance()).energy.inventory.find(x=>x.unit==='mL')!;
      if(BigInt(entry.available)<BigInt(requirement.quantity))
       await a.finance({commandId:'buy-line-fuel-'+index,action:{type:'purchase',unit:'mL',quantity:requirement.quantity,contractId:null}},sum());
    }
   }
   await assign(coal,1);
   const q0=await a.quoteTrip({quoteId:'cancelled-coal-q',trainId,templateId:coal,plannedDepartureSimS:300},sum());
   const cancelled=await a.dispatch({commandId:'cancelled-coal-d',quoteId:q0.quote.quote.id},sum());
   expect(BigInt((await a.inspectManagement()).industry!.mineralReservedKg)).toBeGreaterThan(0n);
   await a.cancel({commandId:'coal-release',tripId:cancelled.receipt.tripId},sum());
   expect((await a.inspectManagement()).industry).toMatchObject({mineAvailableKg:'1100000',mineralReservedKg:'0',plantInputKg:'0',inTransitLossKg:'0'});
   async function runLeg(templateId:string,index:number){
    const q=await a.quoteTrip({quoteId:'industrial-q-'+index,trainId,templateId},sum());
    const d=await a.dispatch({commandId:'industrial-d-'+index,quoteId:q.quote.quote.id},sum());
    const eta=(await a.inspectManagement()).rows.find(x=>x.trainId===trainId)?.trip?.expectedArrivalSimS;
    if(eta===undefined)throw Error('missing active industry train');
    await a.advance(eta,500,sum());
    await a.settle({commandId:'industrial-close-'+index,tripId:d.receipt.tripId},sum());
    const saved=a.snapshot();a=await s.runtime.open(clone(saved));expect(a.snapshot()).toEqual(saved);
   }
   await runLeg(coal,1);
   const receipt=(await a.inspectManagement()).industry!;
   expect(BigInt(receipt.plantInputKg)).toBeGreaterThan(0n);
   expect(receipt.steelAvailableKg).toBe('0');
   await assign(steel,2);
   await expect(a.quoteTrip({quoteId:'too-early-to-haul-steel',trainId,templateId:steel},sum())).rejects.toThrow('industry cargo stock');
   await a.advance(86400,500,sum());
   const production=(await a.inspectManagement()).industry!;
   expect(BigInt(production.steelAvailableKg)).toBeGreaterThan(0n);
   expect(BigInt(production.processedMineralKg)).toBe(BigInt(production.producedSteelKg)+BigInt(production.plantWasteKg));
   await runLeg(steel,2);
   const shipped=(await a.inspectManagement()).industry!;
   expect(BigInt(shipped.steelDeliveredKg)).toBeGreaterThan(0n);
   expect(BigInt(shipped.steelAvailableKg)+BigInt(shipped.steelDeliveredKg)).toBe(BigInt(shipped.producedSteelKg));
   const emptyReturn='industry-return-bsp-tata--rc-fl-01';
   await assign(emptyReturn,3);await runLeg(emptyReturn,3);
   expect((await a.inspectManagement()).rows.find(r=>r.trainId===trainId)?.yardId).toBe('yard-tata-main');
   expect((await a.inspectManagement()).industry?.steelDeliveredKg).toBe(shipped.steelDeliveredKg);
   expect((await a.inspectFinance()).accounting.balanceSheet.totalAssetsMinor).toBe((await a.inspectFinance()).accounting.balanceSheet.totalLiabilitiesAndEquityMinor);
  }finally{s.session.close();}
 },30000);
});
