import { describe, expect, it } from 'vitest';
import { createDemandBook } from '../src/rail/economy/demand';
import { createIndianPlayableScenario } from '../src/rail/guest/private-indian-scenarios';
import { rebuildRailwayRuntime } from '../src/rail/offline/runtime';

describe('RC-18 live passenger demand windows', () => {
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
