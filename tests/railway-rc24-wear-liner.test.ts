import {describe,it,expect} from 'vitest';
import {createIndianPlayableScenario} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import {findOperatingTripReceipt} from '../src/rail/economy/operations';
import {PRIVATE_WEAR_LINER} from '../src/rail/economy/reliability-refit';

const seed=20261203, clone=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
describe('RC24 owned-yard wear liner modification',()=>{
 it('checks compatibility/availability, posts the expense once, preserves route authority and changes future wear',async()=>{
  const sc=await createIndianPlayableScenario({...NEW_PRIVATE_COMPANY_POLICY,companyName:'RC24 installed wear liner',
    baseStationId:'s-csmt',starterModelId:'rc-dp-01',difficulty:'easy',seed});
  try{
   const r=sc.runtime,a=await r.initialize(0,seed,sc.opening),sum=()=>a.snapshot().checksum;
   const trainId=sc.starterTrainId,templateId=sc.starterTemplateId;
   const q={commandId:'rc24-fit',action:{type:'fit-wear-liner',trainId}};
   const first=a.snapshot();
   await expect(a.finance(q,sum())).rejects.toThrow('owned yard');
   expect(a.snapshot()).toEqual(first);
   const unmodified=await r.open(clone(first));
   await a.fleetCommand({commandId:'refit-park',action:'park',trainId,yardId:'yard-csmt-main'},sum());
   const fitted=await a.finance(q,sum()),saved=fitted.snapshot;
   const m=await a.inspectManagement(),train=m.rows.find(t=>t.trainId===trainId)!;
   expect(train.refit?.installed).toMatchObject({wearReductionBps:800,expenseMinor:'1500000'});
   expect(BigInt(fitted.result.cashBeforeMinor)-BigInt(fitted.result.cashAfterMinor)).toBe(BigInt(PRIVATE_WEAR_LINER.expenseMinor));
   expect(fitted.result.journal.flatMap(j=>j.postings).filter(p=>p.accountId==='maintenance').map(p=>p.debitMinor)).toEqual(['1500000']);
   const reopened=await r.open(clone(saved));
   expect(reopened.snapshot()).toEqual(saved);
   await expect(reopened.finance(q,reopened.snapshot().checksum)).rejects.toThrow('already used');
   await expect(a.finance({...q,commandId:'rc24-duplicate'},sum())).rejects.toThrow('incompatible');
   expect(a.snapshot()).toEqual(saved);
   await a.fleetCommand({commandId:'refit-unpark',action:'unpark',trainId,yardId:null},sum());
   const compare=async(c:typeof a,label:string)=>{
    const chk=()=>c.snapshot().checksum;
    const t=(await c.inspectManagement()).templates.find(t=>t.id===templateId)!;
    await c.quoteTrip({quoteId:'modquote-'+label,templateId,trainId},chk());
    const d=await c.dispatch({commandId:'modtrip-'+label,quoteId:'modquote-'+label},chk());
    const eta=c.snapshot().simTimeS+t.durationS;
    await c.advance(eta,500,chk());await c.settle({commandId:'modterminal-'+label,tripId:d.receipt.tripId},chk());
    const f=await c.inspectFinance();
    expect(f.accounting.balanceSheet.totalAssetsMinor).toBe(f.accounting.balanceSheet.totalLiabilitiesAndEquityMinor);
    return {route:t.route,wear:findOperatingTripReceipt(sc.catalog,c.snapshot().state.operations,d.receipt.tripId)!.wear.wearBps};
   };
   const before=await compare(unmodified,'original'),after=await compare(a,'fitted');
   expect(after.route).toEqual(before.route);
   expect(after.wear).toBe(Math.ceil(before.wear*.92));
   expect(after.wear).toBeLessThan(before.wear);
  }finally{sc.session.close();}
 },30000);
});
