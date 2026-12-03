import { describe, expect, it } from 'vitest';
import { prepareMovement } from '../src/rail/movement';
import { RollingStockCatalog, type CatalogField } from '../src/rail/catalog';
import { RailGraph } from '../src/rail/graph';
import { findRoute, policyHash, profileHash } from '../src/rail/routing';
import { diesel, edge, pack, policy } from './fixtures/railway-synthetic';

const fields: CatalogField[]=['name','kind','traction','gaugesMm','voltagesV','frequenciesHz','maxSpeedKmh','rangeM',
  'capacitySeats','cargoCapacityKg','purchasePriceMinor','massKg','energyPerKm'];
// Original synthetic mechanical values, not specifications for any real or private V6 train.
const evidence = {
  edgeId:'ab', mode:'diesel', sourceSha256:'a'.repeat(64), adhesionBps:2500, poweredMassKg:40000, brakedMassKg:60000, consistMassKg:60000,
  powerW:100000, maximumTractiveEffortN:70000, maximumServiceBrakeN:40000,
  davisA_N:1000, davisB_NPerMps:100, davisC_NPerMpsSquared:10, curveResistanceN:0, gradientPermille:20,
};
const initialDynamics={accelerationS:10,brakingS:10,dwellS:[]};
const withEvidence=(changed=evidence)=>({...initialDynamics,physics:{schemaVersion:1,classification:'CALIBRATED_GAME',edges:[changed]}});
async function setup() {
  const graph = new RailGraph(pack({ a:[0,0],b:[1,0] }, [edge('ab','a','b',1000,72)]));
  const catalog = await RollingStockCatalog.prepare({schemaVersion:1,id:'rc09-physics-fixture',revision:1,currency:'INR',entries:[{
    name:'Fictional physics fixture',kind:'locomotive',identity:'fictional',modelRevision:1,
    fieldOrigins:fields.map(field=>({field,classification:'game-balanced',evidenceId:null})),
    energyPerKm:[{mode:'diesel',unit:'mL',quantityPerKm:'1000'}],
    model:{id:'engine',traction:'diesel',gaugesMm:[1676],voltagesV:[],frequenciesHz:[],maxSpeedKmh:72,rangeM:10000,
      capacitySeats:0,cargoCapacityKg:0,purchasePriceMinor:'1000',massKg:40000,
      provenance:{sourceUrl:'urn:railway:rc09-fixture',sourceId:'fixture',sourceVersion:'1',license:'original-fixture',qualityFlags:['SYNTHETIC_NOT_REAL_DATA']}},
  }]});
  const catalogReference=catalog.reference('engine'),profile=catalog.profile(catalogReference),p=policy();
  const request={routeId:'route',graphSha256:graph.graphSha256,trainProfileSha256:await profileHash(profile),policySha256:await policyHash(p),
    profile,policy:p,stopIds:['s-a','s-b'],objective:'time',initialOperating:diesel,maxLabels:20,maxWork:100};
  const route=await findRoute(graph,request);if(!route.ok)throw Error(route.reason);
  const infrastructure={schemaVersion:1,resources:[{id:'block',capacity:1}],edges:[{edgeId:'ab',resourceId:'block'}],nodes:[]};
  const roster=[{trainId:'train',catalogReference,nodeId:'a'}],limits={maxTrips:10,maxPending:10};
  const make=(dynamics:unknown)=>prepareMovement(graph,catalog,infrastructure,[{id:'plan',catalogReference,request,route,dynamics}],roster,limits);
  return {graph,catalog,route,make};
}
describe('RC-09 opt-in movement authority',()=>{
  it('moves on the applied force envelope, uses the plan for evidence and survives restoration',async()=>{
    const {graph,catalog,make,route}=await setup(),legacy=await make(initialDynamics),current=await make(withEvidence());
    const plan=current.plans[0],phase=plan.phases[0];
    expect(phase.speedLimitKmh).toBeGreaterThan(0);
    expect(phase.speedLimitKmh).toBeLessThan(72);
    expect(plan.durationS).toBeGreaterThan(legacy.plans[0].durationS);
    expect(plan.durationS).toBeGreaterThan(route.route.expectedDurationS);
    expect(plan.physicsSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(legacy.plans[0]).not.toHaveProperty('physicsSha256');
    const start=await current.initialize(0,11);
    const booked=await current.reserve(start,{tripId:'trip',trainId:'train',planId:'plan',departureSimS:1});
    const midAt=1+Math.floor(plan.durationS/2);
    const halfway=(await current.advance(booked,midAt,20)).snapshot;
    const before=(await current.inspect(halfway)).trips[0];
    expect(before.status).toBe('RUNNING');expect(before.distanceM).toBeGreaterThan(0);expect(before.distanceM).toBeLessThan(1000);
    expect(before.speedMmPerS*18).toBeLessThanOrEqual(phase.speedLimitKmh*5000);
    const recipe=JSON.parse(JSON.stringify(current.workerRecipe));
    const restarted=await prepareMovement(graph,catalog,recipe.infrastructure,recipe.plans,recipe.roster,recipe.limits);
    expect(restarted.scenarioSha256).toBe(current.scenarioSha256);
    const resumed=await restarted.restore(JSON.parse(JSON.stringify(halfway)));
    const arrival=1+plan.durationS;
    const final=(await restarted.advance(resumed,arrival,20)).snapshot;
    expect(final).toEqual((await current.advance(booked,arrival,20)).snapshot);
    const observed=await restarted.actualJourney(final.state,arrival,'trip');
    expect(observed).toMatchObject({distanceM:1000,elapsedS:plan.durationS,status:'ARRIVED',arrivalSimS:arrival});
    expect(observed.phases[0]).toMatchObject({runningS:plan.durationS,complete:true});
  });
  it('refuses an unbound, underweight, or impossible plan rather than falling back',async()=>{
    const {make}=await setup();
    await expect(make(withEvidence({...evidence,edgeId:'other'}))).rejects.toThrow('missing physics evidence');
    await expect(make(withEvidence({...evidence,mode:'electric'}))).rejects.toThrow('missing physics evidence');
    await expect(make(withEvidence({...evidence,consistMassKg:39999}))).rejects.toThrow('mass below');
    await expect(make(withEvidence({...evidence,maximumTractiveEffortN:1}))).rejects.toThrow();
    const x=await make(withEvidence()),y=await make(withEvidence({...evidence,sourceSha256:'b'.repeat(64)}));
    expect(x.scenarioSha256).not.toBe(y.scenarioSha256);
  });
});
