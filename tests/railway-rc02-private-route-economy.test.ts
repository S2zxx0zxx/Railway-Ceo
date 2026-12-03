import {describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createIndianPlayableScenario,type IndianScenarioChoice} from '../src/rail/guest/private-indian-scenarios';
import {PRIVATE_ROUTE_ECONOMY_POLICY_V1,privateRouteEconomyPolicyV1} from '../src/rail/guest/private-route-economy-policy';

type Golden={
 baseStationId:IndianScenarioChoice['baseStationId'];starterModelId:IndianScenarioChoice['starterModelId'];
 difficulty:IndianScenarioChoice['difficulty'];starterV2:boolean;configuration:string;workerRecipe:string;
 opening:string;snapshot:string;cashMinor:string;
};
const expected=JSON.parse(readFileSync(new URL('./fixtures/rc02-private-economy-before.json',import.meta.url),'utf8')) as {baselineCommit:string;seed:number;rows:Golden[]};
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
describe('RC-02 versioned private route economy authority',()=>{
 it('uses game-calibrated units and exact rounded paise, not estimated profit',()=>{
  const p=PRIVATE_ROUTE_ECONOMY_POLICY_V1;
  expect(Object.isFrozen(p.passenger.rate.easy)).toBe(true);
  expect(p.passenger.rate.easy).toEqual({unit:'paise/km',value:'130',provenance:'CALIBRATED_GAME'});
  const easy=privateRouteEconomyPolicyV1('easy'),realism=privateRouteEconomyPolicyV1('realism');
  expect(easy.commercialQuote(192_000)).toEqual({expectedCostMinor:'3488000',reserveMinor:'9720000',quoteTtlS:3600,delayRateMinorPerSecond:'15',delayCapMinor:'120000'});
  expect(realism.commercialQuote(192_000).expectedCostMinor).toBe('4640000');
  expect(easy.relocationQuote(1499).reserveMinor).toBe('532000');
  expect(easy.relocationQuote(1500).reserveMinor).toBe('564000');
  expect(()=>easy.commercialQuote(-1)).toThrow('Invalid route metres');
  expect(()=>easy.commercialQuote(Infinity)).toThrow('Invalid route metres');
 });
 it('covers all 24 legacy and starter-v2 combinations',()=>{
  expect(expected.baselineCommit).toBe('b23d35a62112b9146b7262931b45d5170fd1a094');
  expect(new Set(expected.rows.map(v=>[v.baseStationId,v.starterModelId,v.difficulty,v.starterV2].join(':'))).size).toBe(24);
 });
 it.each(expected.rows)('preserves $baseStationId $starterModelId $difficulty starter-v2=$starterV2',async q=>{
  const sc=await createIndianPlayableScenario({companyName:'RC-02 Economy Exact',seed:expected.seed,baseStationId:q.baseStationId,starterModelId:q.starterModelId,difficulty:q.difficulty,...(q.starterV2?{economyStart:'starter-v2' as const}:{})});
  try{
   const c=await sc.runtime.initialize(0,expected.seed,sc.opening);
   expect(sc.runtime.configurationSha256).toBe(q.configuration);
   expect(hash(sc.runtime.workerRecipe)).toBe(q.workerRecipe);
   expect(hash(sc.opening)).toBe(q.opening);
   expect(c.snapshot().checksum).toBe(q.snapshot);
   expect((await c.inspectFinance()).accounting.liquidityView.availableCashMinor).toBe(q.cashMinor);
   if(q.starterV2)expect(q.cashMinor).toBe('100000000');
  }finally{sc.session.close();}
 },15000);
});
