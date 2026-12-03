import { describe, expect, it } from 'vitest';
import { createDemandBook, findDemandBucket } from '../src/rail/economy/demand';
import { calculateFare, findRevenueRecord } from '../src/rail/economy/revenue';
import { prepareDispatch } from '../src/rail/dispatch';
import { prepareMovement } from '../src/rail/movement';
import { RailGraph } from '../src/rail/graph';
import { RollingStockCatalog } from '../src/rail/catalog';
import { createIndianPlayableScenario } from '../src/rail/guest/private-indian-scenarios';
import { rebuildRailwayRuntime } from '../src/rail/offline/runtime';

describe('RC-18 live passenger demand windows', () => {
  it.each([false,true])('replenishes a private cohort and locks stock across quote, dispatch and restart (pricing=%s)',async(dynamicPricing)=>{
    const seed=20261130;
    // Use the supported legacy capital profile so this idle fixture can remain
    // solvent until day 120. The normal starter-v2 opening cash is unchanged.
    const sc=await createIndianPlayableScenario({
      companyName:'Cohort renewal fixture',baseStationId:'s-csmt',
      starterModelId:'rc-dp-01',difficulty:'easy',seed,
    });
    try {
      const expectedHigh=dynamicPricing?'590000':'0';
      const r=sc.runtime.workerRecipe;
      let rt=await rebuildRailwayRuntime(r,sc.runtime.configurationSha256);
      if(dynamicPricing){
        const m=r.movement,graph=new RailGraph(r.graph),catalog=await RollingStockCatalog.prepare(r.catalog,r.reviewedEvidence);
        const movement=await prepareMovement(graph,catalog,m.infrastructure,m.plans,m.roster,m.limits);
        const original=r.config.templates.find(t=>t.id===sc.starterTemplateId)!;
        const resolved=movement.plans.find(p=>p.id===original.movementPlanId)!;
        const claim=original.claims[0];
        expect(original.claims).toHaveLength(1);
        expect(claim.pricing.kind).toBe('passenger');
        const prices=['490000',expectedHigh].map((baseMinor,i)=>({id:'tested-'+i,prices:[{bucketId:claim.bucketId,price:{kind:'passenger',
          policy:{baseMinor,rateMinorPerKm:'0',discountBps:0,capMinor:baseMinor}}}]}));
        const responsive={schemaVersion:1,provenance:'CALIBRATED_GAME',tripVariableCostMinor:'0',candidates:prices,
         responses:[{bucketId:claim.bucketId,baseUnits:claim.requested,referenceUnitPriceMinor:'490000',floorUnitPriceMinor:'490000',ceilingUnitPriceMinor:expectedHigh,
          referenceTimeS:resolved.durationS,fareElasticityBps:0,timeElasticityBps:0,serviceQualityBps:10000,seasonBps:10000,minRatioBps:5000,maxRatioBps:30000,marginalCostMinor:'0'}]};
        const config={...r.config,templates:r.config.templates.map(t=>t.id===original.id?{...t,dynamicPricing:responsive}:t)};
        rt=await prepareDispatch(graph,catalog,movement,config,r.lifecycle??undefined,r.fleet??undefined,r.ipoEligibilityPolicy);
      }
      let auth=await rt.initialize(0,seed,sc.opening);
      const templateId=sc.starterTemplateId,trainId=sc.starterTrainId;
      const template=(await auth.inspectManagement()).templates.find(t=>t.id===templateId)!;
      const source=template.claims.find(c=>c.pricing.kind==='passenger')!;
      const anchor=findDemandBucket(auth.snapshot().state.demand,source.bucketId)!;
      const edge=anchor.bucket.intervalEndS;
      const jump=async (until:number)=>{
        for(let i=0;i<200&&auth.snapshot().simTimeS<until;i++)
          await auth.advance(until,250,auth.snapshot().checksum);
        expect(auth.snapshot().simTimeS).toBe(until);
      };
      await jump(edge-86_400);
      const fleet=(action:'park'|'service'|'unpark',yardId:string|null=null)=>auth.fleetCommand({
        commandId:'prepare-'+action,trainId,action,yardId,
      },auth.snapshot().checksum);
      await fleet('park','yard-csmt-main');
      await fleet('service');
      await jump(auth.snapshot().pendingEvents.find(e=>e.kind==='fleet.complete')!.simTimeS);
      await fleet('unpark');
      await jump(edge-1);
      const prior=auth.snapshot();
      const pre=await auth.quoteTrip({quoteId:'old-cohort',templateId,trainId},prior.checksum);
      expect(pre.quote.quote.demandBucketIds).toEqual([source.bucketId]);
      await jump(edge);
      const before=auth.snapshot(),id='pax-cohort:'+source.bucketId+':1';
      expect((await auth.inspectManagement()).passengerDemand[templateId]).toBe(anchor.bucket.total);
      const quote=await auth.quoteTrip({quoteId:'new-cohort',templateId,trainId},before.checksum);
      expect(quote.quote.quote.demandBucketIds).toEqual([id]);
      expect(auth.snapshot()).toEqual(before);
      expect(findDemandBucket(before.state.demand,id)).toBeUndefined();
      const issued=auth.persistedQuotes();
      auth=await rt.openPersisted(JSON.parse(JSON.stringify(before)),JSON.parse(JSON.stringify(issued)));
      await expect(auth.dispatch({commandId:'stale',quoteId:pre.quote.quote.id},auth.snapshot().checksum)).rejects.toThrow();
      const committed=await auth.dispatch({commandId:'reserve-renewed',quoteId:quote.quote.quote.id},auth.snapshot().checksum);
      const saved=committed.snapshot;
      const cohort=findDemandBucket(saved.state.demand,id)!;
      expect(cohort.bucket).toMatchObject({total:anchor.bucket.total,intervalStartS:edge,intervalEndS:edge*2});
      expect(cohort.bucket.reserved).toBeGreaterThan(0);
      if(dynamicPricing){
        const locked=findRevenueRecord(saved.state.revenue,committed.receipt.tripId)?.terms.passengers[0]!;
        expect(locked.bucketId).toBe(id);
        expect(calculateFare({distanceM:template.route.distanceM,policy:locked.policy})).toBe(expectedHigh);
        expect(quote.quote.quote.expectedRevenueMinor).toBe(String(BigInt(cohort.bucket.reserved)*BigInt(expectedHigh)));
      }
      expect(cohort.bucket.available+cohort.bucket.reserved).toBe(cohort.bucket.total);
      expect(findDemandBucket(saved.state.demand,source.bucketId)).toEqual(anchor);
      const reopened=await rt.open(JSON.parse(JSON.stringify(saved)));
      expect(reopened.snapshot()).toEqual(saved);
      expect((await reopened.inspectManagement()).passengerDemand[templateId]).toBe(cohort.bucket.available);
      auth=reopened;
      await jump(edge+template.durationS);
      const {tripId}=committed.receipt;
      const close=await auth.settle({commandId:'settle-renewed',tripId},auth.snapshot().checksum);
      const served=findDemandBucket(close.snapshot.state.demand,id)!;
      expect(served.bucket).toMatchObject({total:cohort.bucket.total,available:cohort.bucket.available,reserved:0,served:cohort.bucket.reserved});
      expect(findRevenueRecord(close.snapshot.state.revenue,tripId)?.closed?.totals.passengerGrossMinor).toBe(quote.quote.quote.expectedRevenueMinor);
      expect((await auth.settle({commandId:'settle-renewed',tripId},auth.snapshot().checksum)).replayed).toBe(true);
    }finally{sc.session.close();}
  },60_000);
  it('matches ticket eligibility at opening and expiry without posting or resetting passenger stock', async () => {
    const seed=20261130;
    const sc=await createIndianPlayableScenario({
      companyName:'Passenger window fixture',
      baseStationId:'s-csmt', starterModelId:'rc-dp-01', difficulty:'easy', seed,
      economyStart:'starter-v2',
    });
    try {
      // Only the fixture changes its finite window. The private runtime recipe, IDs, rules and authorities are unchanged.
      const demand=createDemandBook(sc.opening.demand.buckets.map(e=>e.kind==='passenger'?
        {...e,bucket:{...e.bucket,intervalStartS:10,intervalEndS:60}}:e));
      const runtime=await rebuildRailwayRuntime(sc.runtime.workerRecipe,sc.runtime.configurationSha256);
      const auth=await runtime.initialize(0,seed,{...sc.opening,demand});
      const id=sc.starterTemplateId,quote=(quoteId:string)=>auth.quoteTrip({
        quoteId, templateId:id, trainId:sc.starterTrainId,
      },auth.snapshot().checksum);
      await expect(quote('not-open')).rejects.toThrow('outside OD interval');
      const unstarted=(await auth.inspectManagement()).passengerDemand[id];

      await auth.advance(10,30,auth.snapshot().checksum);
      expect((await auth.inspectManagement()).passengerDemand[id]).toBeGreaterThan(0);
      expect((await quote('just-opened')).quote.issuedAtSimS).toBe(10);
      await auth.advance(59,30,auth.snapshot().checksum);
      expect((await auth.inspectManagement()).passengerDemand[id]).toBeGreaterThan(0);

      await auth.advance(60,30,auth.snapshot().checksum);
      const before=auth.snapshot();
      await expect(quote('just-expired')).rejects.toThrow('outside OD interval');
      expect([unstarted,(await auth.inspectManagement()).passengerDemand[id]]).toEqual([0,0]);
      expect(auth.snapshot().checksum).toBe(before.checksum);

      const reopened=await runtime.open(JSON.parse(JSON.stringify(auth.snapshot())));
      expect((await reopened.inspectManagement()).passengerDemand[id]).toBe(0);
      expect(reopened.snapshot().state.demand).toEqual(demand);
    } finally { sc.session.close(); }
  },30000);
});
