import {describe,it,expect} from 'vitest';
import {createIndianPlayableScenario,INDIAN_HUB_CHOICES,INDIAN_STARTER_CHOICES} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {rebuildRailwayRuntime} from '../src/rail/offline/runtime';
import {findRevenueRecord} from '../src/rail/economy/revenue';
import {findEnergyCloseEvent} from '../src/rail/economy/energy';

const starts=(['easy','realism'] as const).flatMap(difficulty=>
  INDIAN_HUB_CHOICES.flatMap(base=>INDIAN_STARTER_CHOICES.map(starter=>
    ({difficulty,baseStationId:base.id,starterModelId:starter.modelId}))));
const seed=20261203;
const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
describe('RC13 calibrated starter matrix',()=>{
 it.each(starts)('dispatches $starterModelId at $baseStationId ($difficulty) through the rebuilt worker authority',async choice=>{
  const s=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,...choice,companyName:'RC43 opening verification',seed});
  try{
   const r=s.runtime,a=await r.initialize(0,seed,s.opening),sum=()=>a.snapshot().checksum,trainId=s.starterTrainId,templateId=s.starterTemplateId;
   expect(await a.inspectFinance()).toMatchObject({accounting:{liquidityView:{availableCashMinor:'100000000'}}});
   const m=await a.inspectManagement(), route=m.templates.find(t=>t.id===templateId)!;
   expect(m.licensedRoutes?.assignments).toContainEqual(expect.objectContaining({trainId,routeId:route.route.id}));
   expect(m.rows).toHaveLength(1);
   if(choice.baseStationId==='s-sbc'&&choice.starterModelId==='rc-dp-01'){
    expect(templateId).toBe('sbc-pune-branch--rc-dp-01');
    expect(m.licensedRoutes?.routes.map(x=>x.settings.serviceId)).toContain('svc-pune-sbc-branch');
   }
   const q=await a.quoteTrip({quoteId:'matrix-q',trainId,templateId},sum());
   const d=await a.dispatch({commandId:'matrix-depart',quoteId:q.quote.quote.id},sum());
   const worker=await rebuildRailwayRuntime(r.workerRecipe,r.configurationSha256);
   const b=await worker.open(copy(d.snapshot)), bc=()=>b.snapshot().checksum;
   await b.advance(route.durationS,500,bc());
   const end={commandId:'matrix-close',tripId:d.receipt.tripId};
   await b.settle(end,bc());
   expect(findEnergyCloseEvent(b.snapshot().state.energy,end.tripId)?.actual).toEqual(q.quote.quote.energy);
   const record=findRevenueRecord(b.snapshot().state.revenue,end.tripId)!;
   const term=record.terms.passengers[0],receipt=record.closed!.evidence.passengers[0];
   const expected=String(BigInt(receipt.paid)*BigInt(choice.difficulty==='easy'?'2000':'4500'));
   expect(term.refundPolicy).toBeDefined();
   expect(receipt.refundMinor).toBe(expected);
   const view=await b.inspectFinance();
   const posting=view.accounting.journal.filter(x=>x.commandId===b.snapshot().state.closures[0].accountingCommandId)
     .flatMap(x=>x.postings).filter(p=>p.accountId==='refund');
   expect(posting.map(p=>p.debitMinor)).toEqual(BigInt(expected)>0n?[expected]:[]);
   expect(view.accounting.balanceSheet.totalAssetsMinor).toBe(view.accounting.balanceSheet.totalLiabilitiesAndEquityMinor);
   expect((await b.settle(end,bc())).replayed).toBe(true);
  }finally{s.session.close();}
 },30000);
});
