import {PRIVATE_LONG_SAVE,PRIVATE_LONG_SAVE_BOUNDS} from '../offline/private-save-profile';
import {PRIVATE_PAID_MISSIONS} from '../progression/paid-missions';
import {PRIVATE_FLEET_PROGRESS} from '../progression/fleet-progress';
import {PRIVATE_CAPEX_INDEX} from '../economy/region-index';
import {PRIVATE_MARKET_VALUATION} from '../economy/private-market-valuation';
import {PRIVATE_GAME_IPO,DIVIDEND_POLICY} from '../economy/equity';
import {PRIVATE_WEAR_LINER} from '../economy/reliability-refit';
import {PRIVATE_PASSENGER_DEMAND_REVISION, PRIVATE_PASSENGER_PERIOD_S, privateWeeklyPassengerDemand} from './private-passenger-gravity';
import {createPrivateFarePolicy, isPrivateFarePolicyRevision, privateCampaignFreightTariff, privateFreightOutsideWeightV2, privateCampaignPassengerFare, usesPrivateCalibratedTariff, type PrivateFarePolicyRevision} from './private-fare-policy';
import { assertPrivateOpeningAccounting, PRIVATE_STARTER_CASH_MINOR } from './private-opening-accounting';
import {preparePrivateFreightLoads,prepareSharedPrivateFreightLoads,PRIVATE_FREIGHT_LOAD_REVISION,PRIVATE_SHARED_FREIGHT_LOAD_REVISION,PRIVATE_FREIGHT_COHORT_REVISION,PRIVATE_FREIGHT_RETURN_REVISION,PRIVATE_WAGON_LOADING_REVISION,PRIVATE_BALLAST_COMMODITY,type PrivateFreightLoadRevision} from './private-freight-load-policy';
import {buildPrivateTraction, privateEnergyEnvelope, PRIVATE_LOADED_TRACTION_REVISION, isPrivateTractionRevision, type PrivateTractionRevision} from './private-traction-policy';
import {prepareFreightCompartments} from '../economy/freight-compartments';
import {freightPayloadLimitKg} from '../economy/freight-payload';
import {privateRouteEconomyPolicyV1} from './private-route-economy-policy';
import { RailGraph } from '../graph';
import { privateRuntimePolicyV1,privatePlayableClock } from './private-runtime-policy';
import {buildExpandedIndianCorridorGraphPack,buildBatch01Services,PLAYABLE_NETWORK_REVISION,PLAYABLE_NETWORK_V3,hasSerNetwork,hasScopedNetworkLicences,isPlayableNetworkRevision,type PlayableNetworkRevision,DATED_CHAINAGE_NOTICE,GAME_DISTANCE_NOTICE} from './playable-network';
import { prepareFictionalIndianCatalog } from '../catalog/fictional-indian-roster';
import { digest, findRoute, profileHash, policyHash, type RouteSuccess } from '../routing';
import { prepareMovement } from '../movement';
import { BOOKING_LOAD_WEAR, LOCKED_PAID_REFUNDS, SALE_DATE_VALUATION, PRIVATE_FUTURE_RESERVATION, PRIVATE_FEEDER_STORAGE, PRIVATE_FAIR_TIMETABLE,PRIVATE_SCOPED_ROUTE_ASSIGNMENTS, prepareDispatch } from '../dispatch';
import { createDemandBook } from '../economy/demand';
import { createRevenueBook,calculateFare } from '../economy/revenue';
import { createEnergyMarket, applyMarketAction, inspectEnergyMarket, prepareMarketProcurement, marketSnapshotHash } from '../economy/market';
import { createOperatingBook, applyOperatingEvent } from '../economy/operations';
import { createIncentiveBook } from '../economy/incentives';
import { createAccountingBook, applyAccountingCommand, inspectAccountingBook } from '../economy/accounting';
import { createLicensedRouteBook, appendLicensedRouteEvent, routeFee } from '../dispatch/route-book';
import { prepareRouteLicenceQuote } from '../dispatch/route-management';
import { createFictionalEquityBook } from '../economy/equity';
import { createFictionalStockBook } from '../economy/company';
import { createGuestSession } from './index';
import {
  INDIAN_CORRIDOR_STATIONS,
  INDIAN_CORRIDOR_SEGMENTS,
  INDIAN_EDGE_TRACK_CLASS,
  buildIndianCorridorGraphPack,
  PROVISIONAL_IN_REGION_ID,
} from './private-indian-network';

export type IndianHubId = 's-hwh' | 's-ndls' | 's-csmt' | 's-sbc';
export type IndianStarterModelId = 'rc-dp-01' | 'rc-ep-01';
export type IndianDifficulty = 'easy' | 'realism';
export const PRIVATE_REGIONAL_MARKET_REVISION = 'regional-market-v1' as const;
export const PRIVATE_CREW_REST_REVISION='rested-crew-v1' as const;
export const PRIVATE_REGIONAL_DELIVERY_REVISION = 'regional-market-v2' as const;
export const PRIVATE_COMPACT_ENERGY_REVISION = 'regional-market-v3' as const;
const COMPACT_STORAGE = '30000000'; // mL or Wh → 30,000 L or kWh
export const PRIVATE_SUPPLIER_IMPORT_REVISION='regional-supplier-logistics-v1' as const;
export const PRIVATE_DYNAMIC_SUPPLIER_REVISION='regional-supplier-balance-v2' as const;
export type PrivateSupplierRevision=typeof PRIVATE_SUPPLIER_IMPORT_REVISION|typeof PRIVATE_DYNAMIC_SUPPLIER_REVISION;
export const PRIVATE_INDUSTRY_REVISION='mineral-steel-throughput-v1' as const;
export const PRIVATE_SEGMENT_PAYLOAD_REVISION='station-booked-payload-v1' as const;
export const PRIVATE_MIXED_FREIGHT_REVISION='sealed-commodity-wagon-banks-v1' as const;
const GAME_SUPPLIER_REGIONS=[
 {supplierId:'west-supply',leadTimeS:4800,priceMultiplierBps:9460,shippingMinorPerPriceQuantity:'460',capacity:[{unit:'mL',quantity:'30000000'},{unit:'Wh',quantity:'24000000'}]},
 {supplierId:'east-supply',leadTimeS:14400,priceMultiplierBps:9070,shippingMinorPerPriceQuantity:'710',capacity:[{unit:'mL',quantity:'24000000'},{unit:'Wh',quantity:'33000000'}]},
 {supplierId:'deccan-supply',leadTimeS:9600,priceMultiplierBps:9710,shippingMinorPerPriceQuantity:'390',capacity:[{unit:'mL',quantity:'20000000'},{unit:'Wh',quantity:'42000000'}]},
];

// Gameplay calendar, not observations about actual railway supply. Each
// supplier operates independently with its own peak and disruption window.
const GAME_DYNAMIC_SUPPLIERS=[...GAME_SUPPLIER_REGIONS,
 {supplierId:'north-supply',leadTimeS:12000,priceMultiplierBps:9580,shippingMinorPerPriceQuantity:'540',capacity:[{unit:'mL',quantity:'26000000'},{unit:'Wh',quantity:'30000000'}]},
].map((supplier,i)=>({...supplier,rules:supplier.capacity.map(({unit},j)=>{
 const phase=(i+j)%3;
 const seasonal=Array.from({length:3},(_,k)=>k===phase?{demandBps:11500,supplyBps:9000}:{demandBps:9700,supplyBps:10500});
 const startTick=13+19*i+7*j;
 return {unit,seasonal,disruptions:[{id:'game-region-slowdown',startTick,endTick:startTick+4,supplyRetainedBps:5000}]};
})}));


export interface IndianScenarioChoice {
  companyName: string;
  difficulty: IndianDifficulty;
  baseStationId: IndianHubId;
  starterModelId: IndianStarterModelId;
  seed?: number;
  /** Missing on legacy saves: retain the exact authenticated graph and pacing. */
  playableNetworkRevision?: PlayableNetworkRevision;
  /** Missing on pre-existing choices; keep their authenticated genesis unchanged. */
  economyStart?: 'starter-v2';
  /** Missing on existing choices to preserve their original dispatch recipe. */
  freightLoadRevision?: PrivateFreightLoadRevision;
  freightCohortRevision?: typeof PRIVATE_FREIGHT_COHORT_REVISION;
  freightReturnRevision?: typeof PRIVATE_FREIGHT_RETURN_REVISION;
  segmentPayloadRevision?:typeof PRIVATE_SEGMENT_PAYLOAD_REVISION;
  mixedFreightRevision?:typeof PRIVATE_MIXED_FREIGHT_REVISION;
  /** Missing on previous choices to preserve exact authenticated opening history. */
  marketPolicy?: typeof PRIVATE_REGIONAL_MARKET_REVISION | typeof PRIVATE_REGIONAL_DELIVERY_REVISION | typeof PRIVATE_COMPACT_ENERGY_REVISION;
  tractionRevision?: PrivateTractionRevision;
  farePolicyRevision?: PrivateFarePolicyRevision;
  commercialReservationRevision?: typeof PRIVATE_FUTURE_RESERVATION;
  fairTimetableRevision?:typeof PRIVATE_FAIR_TIMETABLE;
  feederRevision?:typeof PRIVATE_FEEDER_STORAGE;
  wagonLoadingRevision?:typeof PRIVATE_WAGON_LOADING_REVISION;
  supplierImportRevision?:PrivateSupplierRevision;
  industryRevision?:typeof PRIVATE_INDUSTRY_REVISION;
  passengerRefundRevision?: typeof LOCKED_PAID_REFUNDS;
  crewRestRevision?: typeof PRIVATE_CREW_REST_REVISION;
  loadWearRevision?: typeof BOOKING_LOAD_WEAR;
  longSaveRevision?:typeof PRIVATE_LONG_SAVE;
  paidMissionsRevision?:typeof PRIVATE_PAID_MISSIONS;
  fleetProgressRevision?:typeof PRIVATE_FLEET_PROGRESS;
  capexIndexRevision?:typeof PRIVATE_CAPEX_INDEX;
  dividendRevision?:typeof DIVIDEND_POLICY;
  stockValuationRevision?:typeof PRIVATE_MARKET_VALUATION;
  ipoRevision?: typeof PRIVATE_GAME_IPO.policyId;
  saleValuationRevision?: typeof SALE_DATE_VALUATION;
  wearLinerRevision?: typeof PRIVATE_WEAR_LINER.id;
  passengerDemandRevision?: typeof PRIVATE_PASSENGER_DEMAND_REVISION;
}

const DAY_S = 86400;
export { PRIVATE_STARTER_CASH_MINOR } from './private-opening-accounting';

export const INDIAN_HUB_CHOICES: readonly { id: IndianHubId; name: string; zone: string; tagline: string }[] = [
  { id: 's-hwh', name: 'Howrah Junction', zone: 'Eastern Hub', tagline: 'Dense suburban & Grand Chord coal/passenger trunk' },
  { id: 's-ndls', name: 'New Delhi', zone: 'Northern Hub', tagline: 'High-speed capital trunk via Agra, Kanpur & Lucknow' },
  { id: 's-csmt', name: 'Mumbai CSMT', zone: 'Western Hub', tagline: 'Konkan/Ghat heavy gradient & Bengaluru-Delhi spines' },
  { id: 's-sbc', name: 'Bengaluru City', zone: 'Southern Hub', tagline: 'Tech corridor to Pune (dual-gauge) and Nagpur' },
];

export const INDIAN_STARTER_CHOICES: readonly {
  modelId: IndianStarterModelId;
  name: string;
  traction: 'diesel' | 'electric';
  speedKmh: number;
  seats: number;
  summary: string;
}[] = [
  { modelId: 'rc-dp-01', name: 'River Finch', traction: 'diesel', speedKmh: 110, seats: 640, summary: 'Versatile BG diesel passenger trainset; runs on both trunk & unelectrified spurs.' },
  { modelId: 'rc-ep-01', name: 'Copper Skylark', traction: 'electric', speedKmh: 125, seats: 720, summary: 'Fast 25kV AC electric trainset; lower energy cost on electrified trunk corridors.' },
];

interface CorridorTemplateSpec {
  id: string;
  name: string;
  color: string;
  modelIds: readonly string[];
  stops: readonly string[];
  freight?: boolean;
  mixed?: boolean;
  altVia?: string;
  segmentPayload?: { passengerAlightIndex?:number; freightBoardIndex?:number };
  sealedCargo?:boolean;
  exactEdgeIds?:readonly string[];
  distanceKind?:'dated-chainage'|'game-distance';
  lineLabel?:string;
  distanceNotice?:string;
  commercialPattern?:string;
  operatingCapKmh?:number;
}

const CORRIDOR_SPECS: readonly CorridorTemplateSpec[] = [
  // Passenger & Express mainlines + Alternate tracks across all 4 hubs
  { id: 'hwh-ddu-chord', name: 'Howrah–Dhanbad Grand Chord', color: '#295e99', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-dp-03', 'rc-ep-03', 'rc-du-01'], stops: ['s-hwh', 's-asn', 's-dhn', 's-gaya', 's-ddu'] },
  { id: 'hwh-ddu-main', name: 'Howrah–Patna Mainline (Alt)', color: '#216d46', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-dp-02', 'rc-ep-02'], stops: ['s-hwh', 's-asn', 's-pnbe', 's-ddu'] },
  { id: 'ddu-hwh-chord', name: 'DDU–Howrah Return Chord', color: '#295e99', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-dp-03', 'rc-ep-03', 'rc-du-01'], stops: ['s-ddu', 's-gaya', 's-dhn', 's-asn', 's-hwh'] },
  { id: 'hwh-tata', name: 'Howrah–Tatanagar Steel Express', color: '#c7a365', modelIds: ['rc-dp-01', 'rc-dp-02', 'rc-ep-01', 'rc-ep-02', 'rc-du-01'], stops: ['s-hwh', 's-kgp', 's-tata'] },
  { id: 'tata-hwh', name: 'Tatanagar–Howrah Return', color: '#c7a365', modelIds: ['rc-dp-01', 'rc-dp-02', 'rc-ep-01', 'rc-ep-02', 'rc-du-01'], stops: ['s-tata', 's-kgp', 's-hwh'] },
  { id: 'hwh-ngp', name: 'Howrah–Nagpur Trunk Express', color: '#a33337', modelIds: ['rc-dp-03', 'rc-ep-02', 'rc-ep-03'], stops: ['s-hwh', 's-kgp', 's-tata', 's-rou', 's-bsp', 's-ngp'] },
  { id: 'ndls-ddu-pryj', name: 'Delhi–Prayagraj Trunk Express', color: '#295e99', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-ep-03', 'rc-dp-03'], stops: ['s-ndls', 's-agc', 's-cnb', 's-pryj', 's-ddu'] },
  { id: 'ndls-ddu-lko', name: 'Delhi–Lucknow–Varanasi Loop (Alt)', color: '#216d46', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-ep-02', 'rc-du-01'], stops: ['s-ndls', 's-agc', 's-cnb', 's-lko', 's-bsb', 's-ddu'] },
  { id: 'ddu-ndls-pryj', name: 'DDU–Delhi Return Trunk', color: '#295e99', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-ep-03', 'rc-dp-03'], stops: ['s-ddu', 's-pryj', 's-cnb', 's-agc', 's-ndls'] },
  { id: 'ndls-bpl', name: 'Delhi–Agra–Bhopal Shatabdi Corridor', color: '#e69f00', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-ep-02', 'rc-ep-03'], stops: ['s-ndls', 's-agc', 's-bpl'] },
  { id: 'bpl-ndls', name: 'Bhopal–Delhi Return Corridor', color: '#e69f00', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-ep-02', 'rc-ep-03'], stops: ['s-bpl', 's-agc', 's-ndls'] },
  { id: 'csmt-pune', name: 'Mumbai CSMT–Pune Deccan Intercity', color: '#295e99', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-ep-02', 'rc-ep-03'], stops: ['s-csmt', 's-pune'] },
  { id: 'pune-csmt', name: 'Pune–Mumbai CSMT Return', color: '#295e99', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-ep-02', 'rc-ep-03'], stops: ['s-pune', 's-csmt'] },
  { id: 'csmt-bpl', name: 'Mumbai–Itarsi–Bhopal Express', color: '#a33337', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-dp-03', 'rc-ep-03'], stops: ['s-csmt', 's-et', 's-bpl'] },
  { id: 'bpl-csmt', name: 'Bhopal–Mumbai Return Express', color: '#a33337', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-dp-03', 'rc-ep-03'], stops: ['s-bpl', 's-et', 's-csmt'] },
  { id: 'sbc-ngp', name: 'Bengaluru–Nagpur Electric Express', color: '#216d46', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-ep-02', 'rc-ep-03', 'rc-du-01'], stops: ['s-sbc', 's-ngp'] },
  { id: 'ngp-sbc', name: 'Nagpur–Bengaluru Return Express', color: '#216d46', modelIds: ['rc-dp-01', 'rc-ep-01', 'rc-ep-02', 'rc-ep-03', 'rc-du-01'], stops: ['s-ngp', 's-sbc'] },
  { id: 'sbc-pune-branch', name: 'Bengaluru–Pune Non-Electrified Corridor', color: '#d97724', modelIds: ['rc-dp-01', 'rc-dp-02', 'rc-du-01'], stops: ['s-sbc', 's-pune'] },
  { id: 'pune-sbc-branch', name: 'Pune–Bengaluru Non-Electrified Return', color: '#d97724', modelIds: ['rc-dp-01', 'rc-dp-02', 'rc-du-01'], stops: ['s-pune', 's-sbc'] },
  { id: 'pryj-lko-diesel', name: 'Prayagraj–Lucknow Heritage Gauge Loop', color: '#8c5a2b', modelIds: ['rc-dp-01', 'rc-dp-02', 'rc-du-01'], stops: ['s-pryj', 's-lko'] },
  // Freight & Heavy Haulage corridors
  { id: 'dhn-tata-coal', name: 'Dhanbad–Tatanagar Mineral Shuttle', color: '#5c4b51', modelIds: ['rc-fl-01', 'rc-du-01'], stops: ['s-dhn', 's-tata'], freight: true },
  { id: 'tata-bsp-steel', name: 'Tatanagar–Rourkela–Bilaspur Freight', color: '#216d46', modelIds: ['rc-fl-01', 'rc-fl-02'], stops: ['s-tata', 's-rou', 's-bsp'], freight: true },
  { id: 'csmt-ngp-freight', name: 'Mumbai–Nagpur Container Trunk', color: '#1f7a8c', modelIds: ['rc-fl-01', 'rc-fl-02'], stops: ['s-csmt', 's-ngp'], freight: true },
  { id: 'ngp-sbc-freight', name: 'Nagpur–Bengaluru South Freight', color: '#1f7a8c', modelIds: ['rc-fl-01', 'rc-fl-02'], stops: ['s-ngp', 's-sbc'], freight: true },
];

// Game services on the same graph and catalogue, not claims about real
// schedules, available real capacity, operators, or directional volumes.
const RETURN_FREIGHT_SPECS: readonly CorridorTemplateSpec[] = [
  { id:'ngp-csmt-freight',name:'Nagpur–Mumbai Container Return',color:'#1f7a8c',
    modelIds:['rc-fl-01','rc-fl-02'],stops:['s-ngp','s-csmt'],freight:true },
  { id:'sbc-ngp-freight',name:'Bengaluru–Nagpur South Freight Return',color:'#1f7a8c',
    modelIds:['rc-fl-02'],stops:['s-sbc','s-ngp'],freight:true },
];

export async function createIndianPlayableScenario(choice: IndianScenarioChoice, options: { qaDatabaseName?: string; privatePlayDatabaseName?: string; allowPrivateMap?: boolean } = {}) {
  const seed = choice.seed ?? 20261130;
  const isEasy = choice.difficulty === 'easy';
  const crewRestS=choice.crewRestRevision===PRIVATE_CREW_REST_REVISION?(isEasy?900:1800):undefined;
  const territoryEnabled=isPlayableNetworkRevision(choice.playableNetworkRevision);
  const difficulty=isEasy?'easy':'realism';
  const timingPolicy=privateRuntimePolicyV1(difficulty);
  const offlinePolicy=territoryEnabled?privatePlayableClock(timingPolicy.offlinePolicy,difficulty):timingPolicy.offlinePolicy;
  const {operationsTiming}=timingPolicy;
  const companyId = 'in-' + choice.companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'railway-ceo';
  const { catalog } = await prepareFictionalIndianCatalog();
  const graphPack = territoryEnabled?buildExpandedIndianCorridorGraphPack(hasSerNetwork(choice.playableNetworkRevision)):buildIndianCorridorGraphPack();
  const graph = new RailGraph(graphPack);

  const dieselOp = { mode: 'diesel' as const, gaugeMm: 1676, voltageV: null, frequencyHz: null };
  const acOp = { mode: 'electric' as const, gaugeMm: 1676, voltageV: 25000, frequencyHz: 50 };
  const routingPolicy = { schemaVersion: 1, mode: isEasy ? 'Easy' : 'Realism', allowReversal: true, inferences: [], modeChanges: [] };
  const routingPolicyHash = await policyHash(routingPolicy);

  // Build validated movement plans, dispatch templates & lifecycle settlement policies
  const rawPlans: Array<Record<string, unknown>> = [];
  const configTemplates: Array<Record<string, unknown>> = [];
  const lifeTemplates: Array<Record<string, unknown>> = [];
  const demandBuckets: Array<Record<string, unknown>> = [];
  const usedBuckets = new Set<string>();
  const industrialFreightAnchors = new Set<string>();
  const weeklyPassengerAnchors: {bucketId:string;total:number}[]=[];
  const routeEconomy=privateRouteEconomyPolicyV1(choice.difficulty);
  const calibratedTariff=usesPrivateCalibratedTariff(choice.farePolicyRevision);
  const freightFare=calibratedTariff?privateCampaignFreightTariff(choice.difficulty,choice.farePolicyRevision):routeEconomy.freightFare;
  const freightOutside=calibratedTariff?privateFreightOutsideWeightV2(choice.difficulty,routeEconomy.demand.freightKg,routeEconomy.demand.freightService):routeEconomy.demand.freightOutside;
  const returnFreight=choice.freightReturnRevision===PRIVATE_FREIGHT_RETURN_REVISION;
  if(returnFreight&&(choice.freightLoadRevision!==PRIVATE_SHARED_FREIGHT_LOAD_REVISION||
    choice.freightCohortRevision!==PRIVATE_FREIGHT_COHORT_REVISION))throw Error('Container return routes require the versioned industrial stock policy');
  const segmented=choice.segmentPayloadRevision===PRIVATE_SEGMENT_PAYLOAD_REVISION;
  if(segmented&&(choice.tractionRevision!==PRIVATE_LOADED_TRACTION_REVISION||choice.freightLoadRevision!==PRIVATE_SHARED_FREIGHT_LOAD_REVISION))throw Error('Station bookings require versioned loaded traction and freight capacity');
  const mixedFreight=choice.mixedFreightRevision===PRIVATE_MIXED_FREIGHT_REVISION;
  if(mixedFreight&&(!segmented||choice.wagonLoadingRevision!==PRIVATE_WAGON_LOADING_REVISION||choice.freightCohortRevision!==PRIVATE_FREIGHT_COHORT_REVISION))
    throw Error('Mixed freight requires authenticated station payload, wagon authority and recurring OD stock');
  const corridorSpecs:readonly CorridorTemplateSpec[]=[
    ...CORRIDOR_SPECS,
    ...(returnFreight?RETURN_FREIGHT_SPECS:[]),
    ...(territoryEnabled?buildBatch01Services(hasSerNetwork(choice.playableNetworkRevision),choice.playableNetworkRevision===PLAYABLE_NETWORK_REVISION):[]),
    ...(segmented?[
      {id:'hwh-tata-local',name:'Howrah–Kharagpur Local + Transfer',color:'#7f996e',modelIds:['rc-dp-01','rc-ep-01'],stops:['s-hwh','s-kgp','s-tata'],segmentPayload:{passengerAlightIndex:1}},
      {id:'hwh-tata-parcel',name:'Kharagpur Parcel Pickup',color:'#917f65',modelIds:['rc-fl-01'],stops:['s-hwh','s-kgp','s-tata'],segmentPayload:{freightBoardIndex:1}},
    ] satisfies CorridorTemplateSpec[]:[]),
    ...(mixedFreight?[{id:'hwh-rou-mixed',name:'Howrah–Rourkela Mixed Cargo',color:'#846943',modelIds:['rc-fl-01'],stops:['s-hwh','s-kgp','s-rou'],segmentPayload:{},sealedCargo:true}] satisfies CorridorTemplateSpec[]:[]),
  ];
  const freightLoads=choice.freightLoadRevision===PRIVATE_SHARED_FREIGHT_LOAD_REVISION
    ?await prepareSharedPrivateFreightLoads(corridorSpecs.filter(s=>s.freight||s.sealedCargo).map(s=>({
      id:s.id,origin:s.stops[0],destination:s.stops[s.stops.length-1],
      ...(s.exactEdgeIds&&s.freight?{gameCargo:'container' as const}:{}),
    })),choice.wagonLoadingRevision===PRIVATE_WAGON_LOADING_REVISION?catalog:undefined)
    :choice.freightLoadRevision===PRIVATE_FREIGHT_LOAD_REVISION?await preparePrivateFreightLoads():undefined;

  const additionalPassengerPoints=territoryEnabled?new Map(graph.snapshot().stations.map(s=>[s.id,s.coordinates] as const)):undefined;
  const ensureBucket = (origin: string, dest: string, kind: 'passenger' | 'freight') => {
    const id = `od-${kind[0]}-${origin.slice(2)}-${dest.slice(2)}`;
    if (!usedBuckets.has(id)) {
      usedBuckets.add(id);
      const gravity=kind==='passenger'&&choice.passengerDemandRevision===PRIVATE_PASSENGER_DEMAND_REVISION;
      const total=gravity?privateWeeklyPassengerDemand(origin,dest,choice.difficulty,additionalPassengerPoints):kind==='passenger'?routeEconomy.demand.passengerSeats:routeEconomy.demand.freightKg;
      if(gravity)weeklyPassengerAnchors.push({bucketId:id,total});
      demandBuckets.push({
        kind,
        bucket: { id, origin, destination: dest, intervalStartS: 0, intervalEndS: gravity?PRIVATE_PASSENGER_PERIOD_S:routeEconomy.demand.windowS, total, available: total, reserved: 0, served: 0 },
      });
    }
    return id;
  };

  const passFareStd = privateCampaignPassengerFare(routeEconomy.passengerFare,choice.difficulty,choice.farePolicyRevision);

  const extraStations=territoryEnabled?graph.snapshot().stations.filter(s=>!INDIAN_CORRIDOR_STATIONS.some(old=>old.id===s.id)):[];
  const infraNodes = [...INDIAN_CORRIDOR_STATIONS.map(s=>s.nodeId),...extraStations.map(s=>s.nodeIds[0])].map(nodeId=>({nodeId, resourceId:'res-'+nodeId}));
  const expandedStationResources=new Set(extraStations.map(s=>'res-'+s.nodeIds[0]));
  const infraEdges = graph.snapshot().edges.map(e => ({ edgeId: e.id, resourceId: 'res-track-' + e.id.replace(/-(fwd|rev)$/, '') }));
  const uniqueRes = new Set<string>();
  const resources: { id: string; capacity: number }[] = [];
  for (const x of [...infraNodes, ...infraEdges]) {
    if (!uniqueRes.has(x.resourceId)) {
      uniqueRes.add(x.resourceId);
      resources.push({ id: x.resourceId, capacity: x.resourceId.startsWith('res-track-batch01-')?1:expandedStationResources.has(x.resourceId)?2:x.resourceId.startsWith('res-n-')?12:4 });
    }
  }

  const preciseEnergy=new Map<string,{planId:string;route:RouteSuccess;policy:NonNullable<Awaited<ReturnType<typeof buildPrivateTraction>>>['energy']}>();
  const calibratedTraction=isPrivateTractionRevision(choice.tractionRevision);
  const trackReceptive=(id:string)=>graph.edge(id).voltageV?.some(v=>v===25000)??false;
  for (const spec of corridorSpecs) {
    for (const modelId of spec.modelIds) {
      const entry = catalog.entry(modelId);
      if (!('energyPerKm' in entry)) continue;
      const ref = catalog.reference(modelId);
      const prof = catalog.profile(ref);
      const profHash = await profileHash(prof);
      const op = entry.model.traction === 'electric' ? acOp : dieselOp;
      const tid = `${spec.id}--${modelId}`;
      const boundServiceId=spec.exactEdgeIds&&hasScopedNetworkLicences(choice.playableNetworkRevision)?tid:spec.id;
      const cap=spec.operatingCapKmh;
      const capSource=cap===undefined?undefined:await digest({policy:PLAYABLE_NETWORK_V3,service:spec.id,cap,edges:spec.exactEdgeIds});
      const servicePolicy=capSource&&spec.exactEdgeIds&&cap!==undefined?{...routingPolicy,edgeSpeedCaps:spec.exactEdgeIds.map(edgeId=>({edgeId,maxSpeedKmh:cap,sourceSha256:capSource}))}:routingPolicy;
      const req = {
        // A commercial licence binds both the path and the engine profile.
        // Keep older company identities intact; only fresh V2 territory plans get model-specific licences.
        routeId: boundServiceId,
        graphSha256: graph.graphSha256,
        trainProfileSha256: profHash,
        policySha256: servicePolicy===routingPolicy?routingPolicyHash:await policyHash(servicePolicy),
        profile: prof,
        policy: servicePolicy,
        stopIds: [...spec.stops],
        ...(spec.exactEdgeIds?{exactEdgeIds:[...spec.exactEdgeIds]}:{}),
        objective: 'time' as const,
        initialOperating: op,
        maxLabels: 2000,
        maxWork: 20000,
      };
      const found = await findRoute(graph, req);
      if (!found.ok) continue;

      const planId = `plan-${tid}`;
      const serviceId = `svc-${boundServiceId}`;
      const dwellS = spec.stops.length > 2 ? new Array(spec.stops.length - 2).fill(180) : [];
      const freightBoard=spec.segmentPayload?.freightBoardIndex??0;
      const freightLoad=!spec.sealedCargo&&freightLoads&&entry.model.cargoCapacityKg>0?freightLoads(modelId,spec.id,spec.freight===true,spec.stops[freightBoard],spec.stops[spec.stops.length-1]):undefined;
      const compartments=spec.sealedCargo?await (async()=>{
        const distinctLoads=[
          {bucketId:ensureBucket(spec.stops[0],spec.stops[2],'freight'),commodityId:PRIVATE_BALLAST_COMMODITY.commodityId,grossDensityGPerM3:PRIVATE_BALLAST_COMMODITY.bulkDensityGPerM3,declaredCapacityKg:180_000,
            boardIndex:0,wagonModelId:'rc-fw-02',count:6,usableVolumePerWagonL:48_000},
          {bucketId:ensureBucket(spec.stops[1],spec.stops[2],'freight'),commodityId:'express-parcels',grossDensityGPerM3:320_000,declaredCapacityKg:125_000,
            boardIndex:1,wagonModelId:'rc-fw-01',count:12,usableVolumePerWagonL:58_000},
        ] as const;
        const assignments=distinctLoads.map(({wagonModelId,boardIndex:_,count,usableVolumePerWagonL,...row})=>{
          const wagon=catalog.entry(wagonModelId).model;
          return {...row,wagons:{schemaVersion:1,axleLimitKg:22500,consistTareKg:entry.model.massKg,
            groups:[{wagonModelId,count,tareKg:wagon.massKg,vehiclePayloadKg:wagon.cargoCapacityKg,usableVolumePerWagonL,axlesPerWagon:4}]}};
        });
        const policy={schemaVersion:1,assignments,evidence:{classification:'CALIBRATED_GAME',sourceSha256:await digest({id:PRIVATE_MIXED_FREIGHT_REVISION,assignments,catalog:catalog.sha256})}};
        return {policy,capacityKg:prepareFreightCompartments(policy,entry.model).capacityKg,distinctLoads};
      })():undefined;
      const maximumCargo=compartments?.capacityKg??(freightLoad?freightPayloadLimitKg(entry.model.cargoCapacityKg,freightLoad):entry.model.cargoCapacityKg);
      const nominal=entry.energyPerKm.find(n=>n.mode===entry.model.traction)?.quantityPerKm;
      const calibrated=calibratedTraction&&nominal?await buildPrivateTraction(entry.model,found.steps,nominal,maximumCargo,trackReceptive):undefined;
      const payloadCapacityKg=choice.tractionRevision===PRIVATE_LOADED_TRACTION_REVISION&&calibrated?85*entry.model.capacitySeats+maximumCargo:0;
      rawPlans.push({ id: planId, catalogReference: ref, request: req, route: found, dynamics: { accelerationS: 45, brakingS: 45, dwellS,...(calibrated?{physics:calibrated.physics}:{}),...(payloadCapacityKg>0?{payloadCapacityKg}:{}) ,...(spec.segmentPayload?{segmentPayload:'explicit-station-load-v1'}:{}) } });
      if(calibrated)preciseEnergy.set(tid,{planId,route:found,policy:calibrated.energy});

      const baseIdle = entry.model.traction === 'electric' ? '25000' : '4000';
      const baseAux = entry.model.traction === 'electric' ? '45000' : '2500';
      const energyFactors = found.steps.map(() => ({
        loadFactorBps: 10000,
        gradeFactorBps: 10000,
        idleQuantityPerHour: baseIdle,
        auxQuantityPerHour: baseAux,
        requestedRegenWh: '0',
        maxRegenBps: 0,
      }));

      const claims: Array<Record<string, unknown>> = [];
      const oIdx = 0;
      const dIdx = spec.stops.length - 1;
      const orig = spec.stops[oIdx];
      const dest = spec.stops[dIdx];
      if (entry.model.capacitySeats > 0) {
        const alight=spec.segmentPayload?.passengerAlightIndex??dIdx;
        const bId = ensureBucket(orig, spec.stops[alight], 'passenger');
        claims.push({
          bucketId: bId,
          boardIndex: oIdx,
          alightIndex: alight,
          requested: entry.model.capacitySeats,
          outsideWeight: routeEconomy.demand.passengerOutside,
          services: [{ serviceId, weight: routeEconomy.demand.passengerService }],
          pricing: { kind: 'passenger', classId: 'std', policy: passFareStd },
        });
      }
      if(compartments){
        for(const c of compartments.distinctLoads){
          industrialFreightAnchors.add(c.bucketId);
          claims.push({bucketId:c.bucketId,boardIndex:c.boardIndex,alightIndex:dIdx,requested:c.declaredCapacityKg,outsideWeight:freightOutside,
            services:[{serviceId,weight:routeEconomy.demand.freightService}],pricing:{kind:'freight',...freightFare}});
        }
      } else if (entry.model.cargoCapacityKg > 0) {
        const bId = ensureBucket(spec.stops[freightBoard], dest, 'freight');
        if(spec.freight)industrialFreightAnchors.add(bId);
        claims.push({
          bucketId: bId,
          boardIndex: freightBoard,
          alightIndex: dIdx,
          requested: Math.floor(entry.model.cargoCapacityKg),
          outsideWeight: freightOutside,
          services: [{ serviceId, weight: routeEconomy.demand.freightService }],
          pricing: { kind: 'freight', ...freightFare },
        });
      }

      const quote=routeEconomy.commercialQuote(found.route.distanceM);
      // New local fares can legitimately be below the legacy flat refund.
      // Seal a bounded policy for that route without rewriting prior saves.
      const legacyRefund=BigInt(isEasy?'2000':'4500');
      const localFare=spec.exactEdgeIds&&entry.model.capacitySeats>0?BigInt(calculateFare({distanceM:found.route.distanceM,policy:passFareStd})):null;
      const passengerRefundMinor=String(localFare!==null&&localFare<legacyRefund?localFare:legacyRefund);
      const dynamicPricing=!compartments&&isPrivateFarePolicyRevision(choice.farePolicyRevision)?createPrivateFarePolicy({
        claims,distanceM:found.route.distanceM,referenceTimeS:found.route.expectedDurationS+dwellS.reduce((a,b)=>a+b,0),
        tripVariableCostMinor:quote.expectedCostMinor,passengerRefundMinor,difficulty:choice.difficulty,
      }):undefined;
      configTemplates.push({
        id: tid,
        movementPlanId: planId,
        serviceId,
        request: req,
        route: found,
        claims,
        energyFactors,
        ...quote,
        ...(dynamicPricing?{dynamicPricing}:{}),
        ...(freightLoad?{freightLoad}:{}),
        ...(compartments?{freightCompartments:compartments.policy}:{}),
        risks: spec.distanceKind?[{id:spec.distanceKind,reason:spec.distanceNotice??(spec.distanceKind==='dated-chainage'?DATED_CHAINAGE_NOTICE:GAME_DISTANCE_NOTICE)},
          {id:'batch01-line-label',reason:spec.lineLabel!},...(spec.commercialPattern?[{id:'service-pattern',reason:spec.commercialPattern}]:[])]:[],
      });

      const terminals: Array<{ stopIndex: number; activity: string }> = [{ stopIndex: 0, activity: 'departure' }];
      for (let i = 1; i < spec.stops.length - 1; i++) terminals.push({ stopIndex: i, activity: 'transit' });
      terminals.push({ stopIndex: spec.stops.length - 1, activity: 'arrival' });
      const refunds = entry.model.capacitySeats > 0 ? [{ classId: 'std', minorPerPaid: passengerRefundMinor }] : [];
      lifeTemplates.push({
        templateId: tid,
        trackClasses: found.steps.map(s => INDIAN_EDGE_TRACK_CLASS.get(s.edgeId) ?? 'main'),
        terminals,
        loadFactorBps: 10000,
        inspectionMode: !isEasy && entry.model.capacitySeats > 0 && !spec.exactEdgeIds ? 'configured' : 'none',
        checkedBps: !isEasy && entry.model.capacitySeats > 0 && !spec.exactEdgeIds ? 4500 : 0,
        collectedBps: !isEasy && entry.model.capacitySeats > 0 && !spec.exactEdgeIds ? 8000 : 0,
        refunds,
        subsidyProgramId: isEasy && !spec.exactEdgeIds && spec.stops[0] === choice.baseStationId && entry.model.capacitySeats > 0 ? 'in-commuter-grant' : null,
      });
    }
  }

  // Ensure every station hub has at least one relocation return plan to allow parking from neighbour stations
  const baseStation = graph.station(choice.baseStationId);
  const baseNodeId = baseStation.nodeIds[0];
  const neighborForHub: Record<IndianHubId, string> = {
    's-hwh': 's-asn',
    's-ndls': 's-agc',
    's-csmt': 's-pune',
    's-sbc': 's-pune',
  };
  const starterEntry = catalog.entry(choice.starterModelId);
  const starterRef = catalog.reference(choice.starterModelId);
  const starterProf = catalog.profile(starterRef);
  const starterOp = 'traction' in starterEntry.model && starterEntry.model.traction === 'electric' ? acOp : dieselOp;

  const relocId = `reloc-${choice.baseStationId.slice(2)}`;
  const relocYardId = `yard-${choice.baseStationId.slice(2)}-main`;
  const relocReq = {
    routeId: relocId,
    graphSha256: graph.graphSha256,
    trainProfileSha256: await profileHash(starterProf),
    policySha256: routingPolicyHash,
    profile: starterProf,
    policy: routingPolicy,
    stopIds: [neighborForHub[choice.baseStationId], choice.baseStationId],
    objective: 'time' as const,
    initialOperating: starterOp,
    maxLabels: 1000,
    maxWork: 10000,
  };
  const relocFound = await findRoute(graph, relocReq);
  const relocTemplates: { templateId: string; yardId: string }[] = [];
  if (relocFound.ok) {
    const planId = `plan-${relocId}`;
    rawPlans.push({ id: planId, catalogReference: starterRef, request: relocReq, route: relocFound, dynamics: { accelerationS: 45, brakingS: 45, dwellS: [] } });
    configTemplates.push({
      id: relocId,
      movementPlanId: planId,
      serviceId: `r36:relocation:${relocId}`,
      request: relocReq,
      route: relocFound,
      claims: [],
      energyFactors: relocFound.steps.map(() => ({ loadFactorBps: 10000, gradeFactorBps: 10000, idleQuantityPerHour: '2000', auxQuantityPerHour: '2000', requestedRegenWh: '0', maxRegenBps: 0 })),
      ...routeEconomy.relocationQuote(relocFound.route.distanceM),
      risks: [],
    });
    lifeTemplates.push({
      templateId: relocId,
      trackClasses: relocFound.steps.map(s => INDIAN_EDGE_TRACK_CLASS.get(s.edgeId) ?? 'main'),
      terminals: [{ stopIndex: 0, activity: 'departure' }, { stopIndex: 1, activity: 'arrival' }],
      loadFactorBps: 10000,
      inspectionMode: 'none',
      checkedBps: 0,
      collectedBps: 0,
      refunds: [],
      subsidyProgramId: null,
    });
    relocTemplates.push({ templateId: relocId, yardId: relocYardId });
  }

  // A haulage chain needs an admissible return, not teleportation of an
  // owned freight train. These game sidings are already in the versioned yard
  // list. No empty leg carries paid freight, subsidy or ticket revenue.
  if(choice.industryRevision===PRIVATE_INDUSTRY_REVISION){
    for(const [origin,dest] of [['s-bsp','s-tata'],['s-tata','s-dhn']] as const){
      for(const modelId of ['rc-fl-01','rc-fl-02'] as const){
        const entry=catalog.entry(modelId);if(!('energyPerKm' in entry))continue;
        const ref=catalog.reference(modelId),profile=catalog.profile(ref);
        const templateId='industry-return-'+origin.slice(2)+'-'+dest.slice(2)+'--'+modelId, planId='plan-'+templateId;
        const request={routeId:templateId,graphSha256:graph.graphSha256,trainProfileSha256:await profileHash(profile),policySha256:routingPolicyHash,
          profile,policy:routingPolicy,stopIds:[origin,dest],objective:'time' as const,
          initialOperating:entry.model.traction==='electric'?acOp:dieselOp,maxLabels:2000,maxWork:20000};
        const route=await findRoute(graph,request);
        if(!route.ok)continue;
        const nominal=entry.energyPerKm.find(n=>n.mode===entry.model.traction)?.quantityPerKm;
        const fitted=calibratedTraction&&nominal?await buildPrivateTraction(entry.model,route.steps,nominal,0,trackReceptive):undefined;
        rawPlans.push({id:planId,catalogReference:ref,request,route,dynamics:{accelerationS:45,brakingS:45,dwellS:[],...(fitted?{physics:fitted.physics}:{})}});
        if(fitted)preciseEnergy.set(templateId,{planId,route,policy:fitted.energy});
        configTemplates.push({id:templateId,movementPlanId:planId,serviceId:'r36:relocation:'+templateId,request,route,claims:[],
          energyFactors:route.steps.map(()=>({loadFactorBps:10000,gradeFactorBps:10000,idleQuantityPerHour:'2000',auxQuantityPerHour:'2000',requestedRegenWh:'0',maxRegenBps:0})),
          ...routeEconomy.relocationQuote(route.route.distanceM),risks:[]});
        lifeTemplates.push({templateId,trackClasses:route.steps.map(e=>INDIAN_EDGE_TRACK_CLASS.get(e.edgeId)??'main'),
          terminals:[{stopIndex:0,activity:'departure'},{stopIndex:1,activity:'arrival'}],loadFactorBps:10000,
          inspectionMode:'none',checkedBps:0,collectedBps:0,refunds:[],subsidyProgramId:null});
        relocTemplates.push({templateId,yardId:'yard-'+dest.slice(2)+'-main'});
      }
    }
  }

  const starterTrainId = 'trn-01';
  const roster = [{ trainId: starterTrainId, catalogReference: starterRef, nodeId: baseNodeId }];
  const movement = await prepareMovement(graph, catalog, { schemaVersion: 1, resources, edges: infraEdges, nodes: infraNodes }, rawPlans, roster, { maxTrips: 500, maxPending: 2000 });

  const demand = createDemandBook(demandBuckets);
  const revenue = createRevenueBook();

  // Energy market (diesel mL + 25kV AC Wh) with initial opening stock already purchased
  // Do not rewrite the opening terms of an authenticated legacy company.
  const compact=choice.marketPolicy===PRIVATE_COMPACT_ENERGY_REVISION;
  const caps = [
    { unit: 'mL' as const, quantity: compact?COMPACT_STORAGE:'100000000' },
    { unit: 'Wh' as const, quantity: compact?COMPACT_STORAGE:'1000000000' },
  ];
  const compactDiesel=isEasy?'12000000':'8000000';
  const compactElectric=isEasy?'24000000':'22000000';
  const marketHasDelivery=compact||choice.marketPolicy===PRIVATE_REGIONAL_DELIVERY_REVISION;
  const homeRegionId=['s-csmt','s-pune'].includes(choice.baseStationId)?'west-supply':
    ['s-sbc','s-ngp'].includes(choice.baseStationId)?'deccan-supply':
    ['s-hwh','s-dhn','s-tata'].includes(choice.baseStationId)?'east-supply':'north-supply';
  let market = createEnergyMarket({
    startSimS: 0,
    periodS: DAY_S,
    seed,
    maxContractDurationS: 14 * DAY_S,
    ...(choice.supplierImportRevision===PRIVATE_DYNAMIC_SUPPLIER_REVISION?{supplierNetwork:{schemaVersion:2,homeRegionId,
      classification:'CALIBRATED_GAME',seasonLengthTicks:90,suppliers:GAME_DYNAMIC_SUPPLIERS.filter(x=>x.supplierId!==homeRegionId)}}:
      choice.supplierImportRevision===PRIVATE_SUPPLIER_IMPORT_REVISION?{supplierNetwork:{schemaVersion:1,homeRegionId,
      suppliers:GAME_SUPPLIER_REGIONS.filter(x=>x.supplierId!==homeRegionId)}}:{}),
    // Opening market configuration lives in the authenticated book. A
    // previous save keeps and replays its original no-balance policy.
    ...(choice.marketPolicy === PRIVATE_REGIONAL_MARKET_REVISION || marketHasDelivery ? {
      regionalDynamics: {
        schemaVersion: marketHasDelivery?2:1,
        regionId: PROVISIONAL_IN_REGION_ID,
        classification: 'CALIBRATED_GAME',
        seasonLengthTicks: 90,
        rules: [
          {
            unit: 'mL',
            ...(marketHasDelivery?{deliveryCapacity:compact?'100000000':caps[0].quantity}:{}),
            seasonal: [10000, 12000, 10000, 8000].map(demandBps => ({ demandBps, supplyBps: 10000 })),
            disruptions: [{ id: 'diesel-delivery-game-disruption', startTick: 135, endTick: 138, supplyRetainedBps: 5000 }],
          },
          {
            unit: 'Wh',
            ...(marketHasDelivery?{deliveryCapacity:compact?'100000000':caps[1].quantity}:{}),
            seasonal: [10000, 8000, 10000, 12000].map(demandBps => ({ demandBps, supplyBps: 10000 })),
            disruptions: [{ id: 'grid-capacity-game-disruption', startTick: 45, endTick: 47, supplyRetainedBps: 5000 }],
          },
        ],
      },
    } : {}),
    procurementPolicy: {
      policyId: 'in-energy-policy-v1',
      revision: 1,
      electricityMode: 'prepaid-stock',
      capacityUpgrades: compact?[]:[
        { unit: 'mL', increment: '50000000', maxCapacity: '300000000', costMinor: '85000000' },
        { unit: 'Wh', increment: '500000000', maxCapacity: '3000000000', costMinor: '95000000' },
      ],
      consultants: [
        { unit: 'mL', feeMinor: '25000000', durationS: 7 * DAY_S, extraDiscountBps: 600 },
        { unit: 'Wh', feeMinor: '25000000', durationS: 7 * DAY_S, extraDiscountBps: 750 },
      ],
    },
    rules: [
      { unit: 'mL', priceQuantity: '1000', minPriceMinor: '7200', meanPriceMinor: '9200', maxPriceMinor: '13200', initialPriceMinor: '8900', reversionBps: 2500, shockAmplitudeMinor: isEasy ? '450' : '1100', contractDiscountBps: 800 },
      { unit: 'Wh', priceQuantity: '1000', minPriceMinor: '520', meanPriceMinor: '740', maxPriceMinor: '1150', initialPriceMinor: '710', reversionBps: 2500, shockAmplitudeMinor: isEasy ? '40' : '110', contractDiscountBps: 900 },
    ],
  }, caps);

  market = applyMarketAction(market, {
    expectedRevision: market.revision,
    action: { type: 'purchase', lotId: 'open-diesel', unit: 'mL', quantity: compact?compactDiesel:isEasy?'35000000':'16000000', contractId: null, availableCashMinor: '5000000000' },
  });
  const elecProc = await prepareMarketProcurement(
    market,
    { availableCashMinor: '5000000000', ledgerRevision: 0 },
    {
      expectedRevision: market.revision,
      expectedMarketSha256: await marketSnapshotHash(market),
      intents: [
        {
          type: 'prepay-electricity',
          contractId: 'open-elec-ctr',
          lotId: 'open-elec',
          quantity: compact?compactElectric:isEasy?'200000000':'100000000',
          expiresAtSimS: 14 * DAY_S,
        },
      ],
    },
  );
  market = elecProc.market;
  const marketView = inspectEnergyMarket(market);
  const energy = marketView.energy;

  const terminalRates: Array<{ stationId: string; activity: 'departure' | 'arrival' | 'transit' | 'handling'; chargeMinor: string }> = [];
  for (const st of [...INDIAN_CORRIDOR_STATIONS,...extraStations]) {
    terminalRates.push(
      { stationId: st.id, activity: 'departure', chargeMinor: isEasy ? '150000' : '240000' },
      { stationId: st.id, activity: 'arrival', chargeMinor: isEasy ? '220000' : '320000' },
      { stationId: st.id, activity: 'transit', chargeMinor: isEasy ? '60000' : '110000' },
      { stationId: st.id, activity: 'handling', chargeMinor: isEasy ? '80000' : '140000' },
    );
  }
  const wearRules = catalog.snapshot().entries
    .filter(e => 'energyPerKm' in e)
    .map(e => ({
      modelId: e.model.id,
      maintenanceIntervalM: 12000000,
      agePeriodS: operationsTiming.agePeriodS,
      ageIncrementBps: operationsTiming.ageIncrementBps,
      maxAgeFactorBps: 18000,
      maxLoadFactorBps: 12000,
      maxWornFactorBps: 16000,
    }));

  const serviceDefaults = {
    intervalS: operationsTiming.serviceIntervalS,
    repairThresholdBps: 3500,
    restoreToBps: 9500,
    scheduledCostMinor: isEasy ? '4500000' : '7500000',
    repairMinorPerBps: isEasy ? '2500' : '4200',
    scheduledDurationS: 1800,
    repairBaseDurationS: 900,
    repairSecondsPerBps: 2,
    usefulLifeS: operationsTiming.serviceUsefulLifeS,
  };

  let operations = createOperatingBook(
    catalog,
    companyId,
    {
      id: 'in-ops-policy-v1',
      trackRates: [
        { regionId: PROVISIONAL_IN_REGION_ID, trackClass: 'main', minorPerKm: isEasy ? '9500' : '14500' },
        { regionId: PROVISIONAL_IN_REGION_ID, trackClass: 'suburban', minorPerKm: isEasy ? '7000' : '10500' },
        { regionId: PROVISIONAL_IN_REGION_ID, trackClass: 'freight', minorPerKm: isEasy ? '8000' : '12000' },
        { regionId: PROVISIONAL_IN_REGION_ID, trackClass: 'branch', minorPerKm: isEasy ? '5500' : '8500' },
      ],
      terminalRates,
      crewRates: [{ roleId: 'loco-pilot', minorPerHour: isEasy ? '48000' : '72000' }],
      crew: [],
      staff: [],
      payrollOriginSimS: operationsTiming.payrollOriginSimS,
      payrollPeriodS: operationsTiming.payrollPeriodS,
      wearRules,
      workforce: {
        ...(crewRestS===undefined?{}:{crewRestS}),
        roles: [
          { roleId: 'ops-coordinator', kind: 'staff', minorPerPeriod: isEasy ? '18000000' : '28000000', regularDutyS: 0, maxDutyS: 0, overtimeFactorBps: 10000 },
          { roleId: 'loco-pilot', kind: 'crew', minorPerPeriod: '0', regularDutyS: 14400, maxDutyS: 86400, overtimeFactorBps: 12500 },
        ],
        staffing: catalog.snapshot().entries.filter(e => 'energyPerKm' in e).map(e => ({ modelId: e.model.id, roles: [{ roleId: 'loco-pilot', count: 1 }] })),
      },
    },
    [{ train: { id: starterTrainId, companyId, modelId: starterEntry.model.id, state: 'IDLE', conditionBps: 10000, baseId: null, routeId: null }, catalogReference: starterRef, acquiredAtSimS: 0, ageAtAcquisitionS: 0, odometerM: 0 }],
  );

  for (const emp of [
    { employeeId: 'crew-pilot-1', roleId: 'loco-pilot' },
    { employeeId: 'crew-pilot-2', roleId: 'loco-pilot' },
    { employeeId: 'hq-ops-desk', roleId: 'ops-coordinator' },
  ]) {
    operations = applyOperatingEvent(catalog, operations, {
      expectedRevision: operations.revision,
      event: { type: 'hire-staff', employeeId: emp.employeeId, roleId: emp.roleId, atSimS: 0 },
    });
  }

  operations = applyOperatingEvent(catalog, operations, {
    expectedRevision: operations.revision,
    event: {
      type: 'configure-maintenance',
      trainId: starterTrainId,
      atSimS: 0,
      service: {
        intervalS: serviceDefaults.intervalS,
        repairThresholdBps: serviceDefaults.repairThresholdBps,
        restoreToBps: serviceDefaults.restoreToBps,
        scheduledCostMinor: serviceDefaults.scheduledCostMinor,
        repairMinorPerBps: serviceDefaults.repairMinorPerBps,
        scheduledDurationS: serviceDefaults.scheduledDurationS,
        repairBaseDurationS: serviceDefaults.repairBaseDurationS,
        repairSecondsPerBps: serviceDefaults.repairSecondsPerBps,
      },
      asset: {
        purchaseMinor: starterEntry.model.purchasePriceMinor,
        residualMinor: String(BigInt(starterEntry.model.purchasePriceMinor) / 10n),
        usefulLifeS: serviceDefaults.usefulLifeS,
      },
    },
  });

  // Subsidies & ticket inspection programs
  // Compatibility boundary: historically an impossible first corridor could
  // produce no opening route. Preserve those signed recipes; select only after
  // authoritative routing succeeds for versioned, newly created companies.
  const validatedOpening=usesPrivateCalibratedTariff(choice.farePolicyRevision);
  const hasStarterTemplate=(id:string)=>configTemplates.some(t=>t.id===id+'--'+choice.starterModelId);
  const starterCorridor=CORRIDOR_SPECS.find(c=>c.stops[0]===choice.baseStationId&&!c.freight&&
    (!validatedOpening||hasStarterTemplate(c.id)));
  if(validatedOpening&&!starterCorridor)throw Error('No validated first service for the selected hub and starter');
  const firstCorridor=starterCorridor??CORRIDOR_SPECS[0];
  const incentives = createIncentiveBook({
    seed,
    programs: isEasy
      ? [{ program: { id: 'in-commuter-grant', budgetMinor: '200000000', remainingMinor: '200000000', startS: 0, endS: 120 * DAY_S }, serviceId: 'svc-' + firstCorridor.id, stopIds: [...firstCorridor.stops], unit: 'passenger', rateMinor: '1800' }]
      : [],
    inspectionPolicies: !isEasy
      ? CORRIDOR_SPECS.filter(c => !c.freight).map(c => ({ serviceId: 'svc-' + c.id, classId: 'std', evasionBps: 700, deterrenceBps: 2500, detectionBps: 8000, fineMinor: '50000', fineCapMinor: '200000' }))
      : [],
    marketing: { budgetMinor: '500000000', halfSaturationMinor: '50000000', maxLiftBps: 3500 },
  }, demand, revenue);

  const equity = createFictionalEquityBook({
    policyId: choice.dividendRevision===DIVIDEND_POLICY?DIVIDEND_POLICY:'in-ipo-policy-v1',
    companyId,
    startSimS: 0,
    founderId: 'ceo-player',
    founderShares: 10000,
    maxIssued: 25000,
    minFounderBps: 4000,
    maxIssueDilutionBps: 6000,
    minPayoffEquityMinor: isEasy ? '100000000' : '250000000',
    minAvailableCashMinor: '50000000',
    subscriptionPriceMinor: '150000',
    minTradePriceMinor: '50000',
    maxTradePriceMinor: '1000000',
    npcs: [
      { ownerId: 'npc-bharat-infra', openingBudgetMinor: '5000000000' },
      { ownerId: 'npc-deccan-capital', openingBudgetMinor: '5000000000' },
      { ownerId: 'npc-eastern-fund', openingBudgetMinor: '5000000000' },
    ],
  });
  const stock = createFictionalStockBook({
    companyId,
    id: choice.stockValuationRevision===PRIVATE_MARKET_VALUATION?PRIVATE_MARKET_VALUATION:'in-stock-valuation-v1',
    startSimS: 0,
    initialMultiplierBps: 10000,
    minMultiplierBps: 5000,
    maxMultiplierBps: 30000,
    maxEventImpactBps: 2500,
  });

  const compatPolHash = routingPolicyHash;
  const routeCompatibility=configTemplates.flatMap(t=>{
    const req=t.request as {routeId:string;policySha256:string};
    return req.policySha256!==compatPolHash?[{routeId:req.routeId,compatibilitySha256:req.policySha256}]:[];
  });
  const routePolicy = {
    id: 'in-route-licence-v1',
    companyId,
    graphSha256: graph.graphSha256,
    catalogSha256: catalog.sha256,
    compatibilitySha256: compatPolHash,
    ...(routeCompatibility.length?{routeCompatibility}:{}),
    ...routeEconomy.licence,
  };
  let routes = createLicensedRouteBook(routePolicy);

  const firstTmplId = `${firstCorridor.id}--${choice.starterModelId}`;
  const returnCorridor = CORRIDOR_SPECS.find(c => !c.freight && c.stops[0] === firstCorridor.stops[firstCorridor.stops.length - 1] && c.stops[c.stops.length - 1] === firstCorridor.stops[0] && (!validatedOpening||hasStarterTemplate(c.id)));
  const openCorridors = [firstCorridor, ...(returnCorridor ? [returnCorridor] : [])];
  // A new company starts with 10 lakh spendable cash *after* the sponsored
  // starter rolling stock, stored energy and route licences are journalled.
  const seededStarter=choice.economyStart==='starter-v2';
  const openCashMinor = seededStarter ? PRIVATE_STARTER_CASH_MINOR : isEasy ? '5000000000' : '2200000000';
  const sponsoredLicences=seededStarter?openCorridors.reduce((sum,corr)=>{
    const entry=configTemplates.find(t=>t.id===`${corr.id}--${choice.starterModelId}`);
    if(!entry)return sum;
    const metres=(entry.route as {route:{distanceM:number}}).route.distanceM;
    return sum+BigInt(routeFee(routes.policy,'create',metres));
  },0n):0n;
  const openingEnergyCost = marketView.inventory.lots.reduce((sum,lot)=>sum+BigInt(lot.originalCostMinor),0n);
  const totalOpenCash = BigInt(openCashMinor) + BigInt(starterEntry.model.purchasePriceMinor)
    + openingEnergyCost + sponsoredLicences;
  // Additional missions use the same persisted, replayed governance counters.
  // Never retrofit a new policy onto an existing authenticated save.
  const extendedMissions=[
    {id:'westbound-pioneer',metric:'completed-trips',target:12,points:30},
    {id:'sunrise-dispatcher',metric:'on-time-trips',target:12,points:30},
    {id:'corridor-cartographer',metric:'served-routes',target:5,points:45},
    {id:'wheelwright',metric:'service-completions',target:3,points:25},
    {id:'national-hauler',metric:'completed-trips',target:30,points:65},
    {id:'signal-master',metric:'on-time-trips',target:30,points:65},
    {id:'network-builder',metric:'served-routes',target:8,points:75},
    {id:'depot-veteran',metric:'service-completions',target:8,points:50},
  ] as const;
  const campaign=[...(seededStarter?extendedMissions:[]),...(choice.paidMissionsRevision===PRIVATE_PAID_MISSIONS?[
    {id:'paid-passenger-debut',metric:'paid-passenger-trips',target:1,points:5},
    {id:'first-commercial-freight',metric:'paid-freight-trips',target:1,points:15},
    {id:'freight-regular',metric:'paid-freight-trips',target:10,points:30},
  ] as const:[])];
  const governancePolicy = {
    id: 'in-gov-policy-v1',
    companyId,
    startSimS: 0,
    reviewPeriodS: 30 * DAY_S,
    gracePeriodS: isEasy ? 3 * DAY_S : 2 * DAY_S,
    minOperatingCashMinor: '0',
    minPayoffEquityMinor: '0',
    rescueBudgetMinor: isEasy ? '3000000000' : '1500000000',
    maxRescues: 3,
    rescueTermS: 30 * DAY_S,
    rescueInterestBps: isEasy ? 600 : 1100,
    liquidationRecoveryBps: 6500,
    milestones: [
      { id: 'first-dispatch', metric: 'completed-trips', target: 1 },
      { id: 'regional-operator', metric: 'completed-trips', target: 5 },
      { id: 'trunk-network', metric: 'served-routes', target: 3 },
      { id: 'punctual-champion', metric: 'on-time-trips', target: 5 },
      { id: 'maintenance-pro', metric: 'service-completions', target: 1 },
      ...campaign.map(({id,metric,target})=>({id,metric,target})),
    ],
    unlocks: [
      { id: 'zonal-express-charter', minCompletedTrips: 3, minReliabilityBps: 7500, minAvailableCashMinor: '500000000', minEquityMinor: '500000000', requiredMilestones: ['first-dispatch'], fleetLimit: 12 },
      { id: 'national-corridor-licence', minCompletedTrips: 12, minReliabilityBps: 8500, minAvailableCashMinor: '1500000000', minEquityMinor: '1500000000', requiredMilestones: ['regional-operator', 'trunk-network'], fleetLimit: 40 },
    ],
    progression: {
      difficulty: choice.difficulty,
      scenarioPolicySha256: await profileHash(starterProf),
      rewards: [
        { milestoneId: 'first-dispatch', points: 10 },
        { milestoneId: 'regional-operator', points: 25 },
        { milestoneId: 'trunk-network', points: 40 },
        { milestoneId: 'punctual-champion', points: 35 },
        { milestoneId: 'maintenance-pro', points: 20 },
        ...campaign.map(({id,points})=>({milestoneId:id,points})),
      ],
      recoveryOfferIds: ['rescue-relief-offer'],
    },
  };

  let accounting = await createAccountingBook(String(totalOpenCash), 0, {
    creditLimitMinor: isEasy ? '5000000000' : '3000000000',
    maxInterestBps: 1800,
    interestPeriodS: 30 * DAY_S,
    maxTermS: 180 * DAY_S,
    ordinary: {
      offers: [
        { offerId: 'bharat-rail-term-loan', lenderId: 'sim-bank-of-bharat', validFromSimS: 0, expiresAtSimS: 120 * DAY_S, minPrincipalMinor: '50000000', maxPrincipalMinor: '1000000000', interestBps: isEasy ? 650 : 950, termS: 60 * DAY_S, installmentPeriodS: 15 * DAY_S, earlyRepayment: 'allowed', minAvailableCashMinor: '10000000' },
        { offerId: 'deccan-infra-bond', lenderId: 'sim-deccan-rail-finance', validFromSimS: 0, expiresAtSimS: 120 * DAY_S, minPrincipalMinor: '200000000', maxPrincipalMinor: '2500000000', interestBps: isEasy ? 550 : 850, termS: 90 * DAY_S, installmentPeriodS: 30 * DAY_S, earlyRepayment: 'allowed', minAvailableCashMinor: '50000000' },
        { offerId: 'rescue-relief-offer', lenderId: 'sim-state-rail-liquidity', validFromSimS: 0, expiresAtSimS: 120 * DAY_S, minPrincipalMinor: '10000000', maxPrincipalMinor: isEasy ? '3000000000' : '1500000000', interestBps: isEasy ? 600 : 1100, termS: 30 * DAY_S, installmentPeriodS: 30 * DAY_S, earlyRepayment: 'allowed', minAvailableCashMinor: '0' },
      ],
      maxActiveLoans: 4,
      maxReservationOverrunMinor: isEasy ? '500000000' : '250000000',
    },
  }, { catalog, demand, revenue, energy, operations, incentives, market });

  const applyOpenAcc = async (action: unknown) => {
    accounting = await applyAccountingCommand(accounting, { catalog, demand, revenue, energy, operations, incentives, market, routes }, {
      expectedRevision: accounting.revision,
      expectedSources: { demand: demand.revision, revenue: revenue.revision, energy: energy.revision, operations: operations.revision, incentives: incentives.revision, market: market.revision, routes: routes.revision },
      commandId: 'open-' + accounting.revision,
      action,
    });
  };
  await applyOpenAcc({ type: 'acquire-asset', atSimS: 0, trainId: starterTrainId });
  await applyOpenAcc({ type: 'buy-energy', atSimS: 0, lotId: 'open-diesel' });
  await applyOpenAcc({ type: 'buy-energy', atSimS: 0, lotId: 'open-elec' });

  // Post the sponsored opening corridor licences using their actual engine fees.
  for (let ci = 0; ci < openCorridors.length; ci++) {
    const corr = openCorridors[ci];
    const tmplId = `${corr.id}--${choice.starterModelId}`;
    const tmpl = configTemplates.find(t => t.id === tmplId) as any;
    if (tmpl) {
      const lifeTmpl = lifeTemplates.find(l => l.templateId === tmplId)! as any;
      const qId = `open-route-q-${ci + 1}`;
      const putId = `open-route-put-${ci + 1}`;
      const quote = await prepareRouteLicenceQuote(graph, accounting, { catalog, demand, revenue, energy, operations, incentives, market, routes }, {
        quoteId: qId,
        operation: 'create',
        expectedRouteRevision: routes.revision,
        expectedAccountingRevision: accounting.revision,
        settings: { name: corr.name, color: corr.color, serviceId: tmpl.serviceId, fares: [{ classId: 'std', policy: passFareStd }], inspection: { mode: lifeTmpl.inspectionMode, checkedBps: lifeTmpl.checkedBps, collectedBps: lifeTmpl.collectedBps } },
        catalogReference: starterRef,
        request: tmpl.request,
        route: tmpl.route,
      });
      routes = appendLicensedRouteEvent(routes, routes.revision, { type: 'put', eventId: putId, atSimS: 0, quote });
      await applyOpenAcc({ type: 'route-licence', atSimS: 0, eventId: putId });
      if (ci === 0) {
        routes = appendLicensedRouteEvent(routes, routes.revision, { type: 'assign', eventId: 'open-route-assign-1', routeId: quote.descriptor.routeId, routeVersion: quote.descriptor.version, trainId: starterTrainId, atSimS: 0 });
      }
    }
  }

  // Own all 4 major hubs + yards with starter at chosen baseStationId
  const hubKeys:string[] = [...INDIAN_HUB_CHOICES.map(h=>h.id),...(choice.industryRevision===PRIVATE_INDUSTRY_REVISION?['s-dhn','s-tata','s-bsp']:[])];
  // Paid operating rights at existing terminals. Existing companies keep their exact fleet config.
  const yardMarkets=choice.playableNetworkRevision===PLAYABLE_NETWORK_REVISION
    ?['s-bwn','s-bdc','s-agc','s-pune','s-bwt','s-kgp','s-rou']:[];
  hubKeys.push(...yardMarkets);
  const bases = hubKeys.map(hId => ({ id: 'base-' + hId.slice(2), companyId, stationId: hId, capacity: hId === choice.baseStationId ? 6 : 4 }));
  const yards = hubKeys.map(hId => ({ id: 'yard-' + hId.slice(2) + '-main', baseId: 'base-' + hId.slice(2), capacity: hId === choice.baseStationId ? 6 : 4 }));
  const anchors = hubKeys.map(hId => ({ baseId: 'base-' + hId.slice(2), nodeId: graph.station(hId).nodeIds[0] }));

  const fleetConfig = {
    schemaVersion: 1,
    bases,
    yards,
    anchors,
    opening: [{ trainId: starterTrainId, yardId: null }],
    relocations: relocTemplates,
    maxHistory: choice.longSaveRevision===PRIVATE_LONG_SAVE?PRIVATE_LONG_SAVE_BOUNDS.maxFleetHistory:20000,
  };

  const events = [
    { id: 'festival-passenger-rush', kind: 'seasonal-demand' as const, startSimS: 3 * DAY_S, endSimS: 10 * DAY_S, stationIds: [choice.baseStationId, choice.baseStationId === 's-ndls' ? 's-csmt' : 's-ndls'] },
    { id: 'corridor-green-signal-drive', kind: 'speed-boost' as const, startSimS: 14 * DAY_S, endSimS: 21 * DAY_S, stationIds: [] },
    { id: 'industrial-freight-push', kind: 'seasonal-demand' as const, startSimS: 22 * DAY_S, endSimS: 32 * DAY_S, stationIds: ['s-dhn', 's-tata'] },
  ];

  const rivals = {
    schemaVersion: 1,
    startSimS: 0,
    periodS: DAY_S,
    rivals: [
      { id: 'rival-rajputana', name: 'Rajputana Express Co. (Sim)', openingTrips: 1, tripsPerPeriod: isEasy ? 1 : 2, maxTrips: 120 },
      { id: 'rival-dakshin', name: 'Dakshin Cargo Line (Sim)', openingTrips: 0, tripsPerPeriod: 1, maxTrips: 90 },
      { id: 'rival-indus', name: 'Indus Metro Freight (Sim)', openingTrips: 0, tripsPerPeriod: isEasy ? 1 : 2, maxTrips: 100 },
    ],
  };

  const dispatchConfig = {
    schemaVersion: 1,
    governance: governancePolicy,
    templates: configTemplates,
    maxPending: 2000,
    maxQuotes: 500,
    maxReceipts: choice.longSaveRevision===PRIVATE_LONG_SAVE?PRIVATE_LONG_SAVE_BOUNDS.maxReceipts:5000,
    maxBulk: 20,
    allowDynamicFares: true,
    ...(choice.fairTimetableRevision===PRIVATE_FAIR_TIMETABLE?{fairTimetable:PRIVATE_FAIR_TIMETABLE}:{}),
    ...(hasScopedNetworkLicences(choice.playableNetworkRevision)?{scopedRouteAssignments:PRIVATE_SCOPED_ROUTE_ASSIGNMENTS}:{}),
    // Fictional game throughput, not reported mineral or steel production.
    ...(choice.industryRevision===PRIVATE_INDUSTRY_REVISION?{industryPolicy:{schemaVersion:1,periodS:DAY_S,mineWarehouseKg:3_000_000,
      mineOpeningKg:1_100_000,mineKgPerPeriod:550_000,plantInputCapKg:2_400_000,plantOutputCapKg:1_800_000,
      batchesPerPeriod:6,mineralPerBatchKg:50_000,steelPerBatchKg:36_000}}:{}),
    ...(market.config.supplierNetwork?{supplierPolicySha256:await digest(market.config.supplierNetwork)}:{}),
    // Fictional, shared provisional regional bus. These are minute meter
    // allocations; no claim is made about the real corridor's substations.
    ...(choice.feederRevision===PRIVATE_FEEDER_STORAGE?{feederStorage:{schemaVersion:1,regionId:graph.regionId,
      capacityWh:900_000,chargeWhPerMinute:50_000,exportWhPerMinute:20_000,exportPaisePerKWh:240,chargeEfficiencyBps:9200}}:{}),
    ...(choice.commercialReservationRevision===PRIVATE_FUTURE_RESERVATION?{futureReservationMaxS:3600}:{}),
    ...(weeklyPassengerAnchors.length?{recurringPassenger:{schemaVersion:1,periodS:PRIVATE_PASSENGER_PERIOD_S,anchors:weeklyPassengerAnchors}}:{}),
    ...(choice.freightCohortRevision===PRIVATE_FREIGHT_COHORT_REVISION?{recurringFreight:{schemaVersion:1,anchorBucketIds:[...industrialFreightAnchors]}}:{}),
    commerce: {
      ...(yardMarkets.length?{yardOffers:yardMarkets.map(id=>'yard-'+id.slice(2)+'-main')}:{}),
      allowBuyTrain: 'yes',
      allowSellTrain: 'yes',
      allowExpandYard: 'yes',
      yardExpandCostMinor: '450000000',
      yardStepCapacity: 2,
      maxYardCapacity: 14,
      resaleRecoveryBps: 7800,
      serviceDefaults,
    },
    progressionEvents: events,
    progressionRivals: rivals,
  };

  const lifecycle = {
    schemaVersion: 1,
    templates: lifeTemplates,
    ...(choice.fleetProgressRevision===PRIVATE_FLEET_PROGRESS||choice.capexIndexRevision===PRIVATE_CAPEX_INDEX||choice.dividendRevision===DIVIDEND_POLICY||choice.stockValuationRevision===PRIVATE_MARKET_VALUATION||choice.saleValuationRevision===SALE_DATE_VALUATION||preciseEnergy.size||choice.passengerRefundRevision===LOCKED_PAID_REFUNDS||crewRestS!==undefined||choice.loadWearRevision===BOOKING_LOAD_WEAR||choice.wearLinerRevision===PRIVATE_WEAR_LINER.id?{actualSettlement:{partialDelivery:'reached-stations',...(choice.fleetProgressRevision===PRIVATE_FLEET_PROGRESS?{fleetProgress:PRIVATE_FLEET_PROGRESS}:{}),...(choice.capexIndexRevision===PRIVATE_CAPEX_INDEX?{capexIndex:PRIVATE_CAPEX_INDEX}:{}),...(choice.dividendRevision===DIVIDEND_POLICY?{dividends:DIVIDEND_POLICY}:{}),...(choice.stockValuationRevision===PRIVATE_MARKET_VALUATION?{stockValuation:PRIVATE_MARKET_VALUATION}:{}),...(choice.saleValuationRevision===SALE_DATE_VALUATION?{saleValuation:SALE_DATE_VALUATION}:{}),...(choice.wearLinerRevision===PRIVATE_WEAR_LINER.id?{wearLiner:PRIVATE_WEAR_LINER.id}:{}),...(choice.loadWearRevision===BOOKING_LOAD_WEAR?{wearLoad:BOOKING_LOAD_WEAR}:{}),...(crewRestS===undefined?{}:{crewRestS}),...(choice.passengerRefundRevision===LOCKED_PAID_REFUNDS?{passengerRefunds:LOCKED_PAID_REFUNDS}:{}),energyPlans:[...preciseEnergy].map(([id,p])=>privateEnergyEnvelope(id,p.route.steps,movement.plans.find(m=>m.id===p.planId)!.phases,p.policy))}}:{}),
    crew: [{ trainId: starterTrainId, employeeIds: ['crew-pilot-1'] }],
  };

  const runtime = await prepareDispatch(graph, catalog, movement, dispatchConfig, lifecycle, fleetConfig, choice.ipoRevision===PRIVATE_GAME_IPO.policyId?PRIVATE_GAME_IPO:undefined);
  const opening = { demand, revenue, energy, operations, incentives, accounting, market, routes, equity, stock };

  if (seededStarter) {
    assertPrivateOpeningAccounting({
      book: accounting,
      view: await inspectAccountingBook(accounting, { catalog, ...opening }),
      starterTrainId,
      movementTrainIds: roster.map(train => train.trainId),
      fleetTrainIds: fleetConfig.opening.map(train => train.trainId),
      trainCostMinor: starterEntry.model.purchasePriceMinor,
      energyCostMinor: openingEnergyCost,
      routeFeeMinor: sponsoredLicences,
    });
  }

  const session = createGuestSession({
    runtime,
    limits: choice.longSaveRevision===PRIVATE_LONG_SAVE?PRIVATE_LONG_SAVE_BOUNDS.save:{ maxJournalEntries:5000,maxBytes:32000000 },
    offlinePolicy,
    startSimS: 0,
    seed,
    opening,
    workerTimeoutMs: 60000,
  }, {
    qaDatabaseName: options.qaDatabaseName,
    privatePlayDatabaseName: options.privatePlayDatabaseName,
    allowPrivateMap: options.allowPrivateMap ?? !options.qaDatabaseName,
  });

  return {
    session,
    runtime,
    opening,
    catalog,
    graph,
    starterTemplateId: firstTmplId,
    starterTrainId,
    baseStationName: baseStation.name,
    starterName: starterEntry.name,
  };
}
