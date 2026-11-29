// R23: deterministic game-energy contracts; no real-world coefficients supplied.
import { decodeEnergyAmount, decodeEnergyContract, decodeEnergyLot } from '../../domain/models';
import { integer, minor, energyQuantity, metres, seconds, basisPoints, speedKmh } from '../../domain/units';
import { object, list, distinct, enumeration, id, refine, nullable, record, version1, sha256, type Decoded } from '../../domain/validation';
import { RollingStockCatalog, type CatalogReference } from '../catalog';
import { RailGraph, type ReadonlyTree } from '../graph';
import { RailCompatibility } from '../compatibility';
import { canonicalRequest, profileHash, digest } from '../routing';
import { validateRouteSnapshot } from '../quotes';

const fail=(s:string):never=>{throw new TypeError('Energy: '+s);};
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
const unit=enumeration(['Wh','mL','g']);
type Unit=Decoded<typeof unit>;
const mode=enumeration(['diesel','electric','steam']);
const positive=refine(energyQuantity,n=>n!=='0','positive quantity required');
const factor=(v:unknown,p?:string)=>integer(v,p,1,100000);
const qty=(v:bigint)=>energyQuantity(String(v));
const money=(v:bigint)=>minor(String(v));
const ceil=(n:bigint,d:bigint)=>(n+d-1n)/d;
const min=(a:bigint,b:bigint)=>a<b?a:b;
function freeze<T>(v:T):ReadonlyTree<T>{
  if(v!==null&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v);}
  return v as ReadonlyTree<T>;
}
const segmentShape={mode,distanceM:metres,runningS:seconds,idleS:seconds,loadFactorBps:factor,gradeFactorBps:factor,idleQuantityPerHour:energyQuantity,auxQuantityPerHour:energyQuantity,requestedRegenWh:energyQuantity,maxRegenBps:basisPoints};
const legacySegment=object(segmentShape),speedSegment=object({...segmentShape,speedFactorBps:factor});
const segment=(v:unknown,p='segment')=>Object.hasOwn(record(v,p),'speedFactorBps')?speedSegment(v,p):{...legacySegment(v,p),speedFactorBps:10000}; // exactly neutral for legacy R23 calls only
/** E08/E09: nominal per-km rate from exact catalog revision, explicit scenario
 * load/consist and grade factors, idle and auxiliary per-hour quantities.
 * Each segment rounds traction and combined stationary/aux draw up; regeneration
 * rounds down, bounded by requested recovery and fraction of traction only.
 * Missing nominal is an error, not zero. No sale/export of electricity. */
export function estimateEnergy(catalog:RollingStockCatalog,reference:unknown,input:unknown){
  const e=catalog.resolve(reference),segments=list(segment,1,100000)(input);
  if(!('energyPerKm' in e))return fail('unpowered stock has no independent energy model');
  const rows=segments.map(s=>{
    const nominal=e.energyPerKm.find(n=>n.mode===s.mode)??fail('missing nominal rate for mode');
    if(s.distanceM>0&&s.runningS===0)fail('moving segment requires running time');
    if(s.mode!=='electric'&&(s.requestedRegenWh!=='0'||s.maxRegenBps!==0))fail('regeneration requires electric mode');
    const traction=ceil(BigInt(nominal.quantityPerKm)*BigInt(s.distanceM)*BigInt(s.loadFactorBps)*BigInt(s.gradeFactorBps)*BigInt(s.speedFactorBps),1000000000000000n);
    const aux=ceil(BigInt(s.idleQuantityPerHour)*BigInt(s.idleS)+BigInt(s.auxQuantityPerHour)*(BigInt(s.runningS)+BigInt(s.idleS)),3600n);
    const regen=min(BigInt(s.requestedRegenWh),traction*BigInt(s.maxRegenBps)/10000n);
    return {mode:s.mode,unit:nominal.unit,traction:qty(traction),idleAndAux:qty(aux),regenerated:qty(regen),net:qty(traction+aux-regen)};
  });
  const sums=new Map<Unit,bigint>();
  for(const r of rows)sums.set(r.unit,(sums.get(r.unit)??0n)+BigInt(r.net));
  return freeze({segments:rows,energy:[...sums].filter(([,n])=>n>0n).sort((a,b)=>order(a[0],b[0])).map(([unit,n])=>decodeEnergyAmount({unit,quantity:qty(n)}))});
}
const amount=object({unit,quantity:positive});
const amounts=distinct(list(amount,0,3),v=>v.unit);
const source=refine(object({kind:enumeration(['spot','contract']),contractId:nullable(id),priceMinor:minor,priceQuantity:positive}),s=>(s.kind==='contract')===(s.contractId!==null),'source identity mismatch');
const registerContract=object({type:enumeration(['register-contract']),contract:decodeEnergyContract});
const purchase=object({type:enumeration(['purchase']),lotId:id,energy:amount,source,availableCashMinor:minor});
const reserveShape={type:enumeration(['reserve']),reservationId:id,requirements:amounts};
const legacyReserve=object(reserveShape),boundReserve=object({...reserveShape,planSha256:sha256});
type ReserveEvent=Decoded<typeof legacyReserve>&{planSha256?:string};
const reserve=(v:unknown,p='reserve'):ReserveEvent=>Object.hasOwn(record(v,p),'planSha256')?boundReserve(v,p):legacyReserve(v,p);
const closeShape={type:enumeration(['close']),reservationId:id,outcome:enumeration(['consumed','released']),actual:amounts};
const releaseValid=(e:{outcome:string;actual:readonly unknown[]})=>e.outcome!=='released'||e.actual.length===0;
const legacyClose=refine(object(closeShape),releaseValid,'release cannot consume energy'),boundClose=refine(object({...closeShape,planSha256:sha256,evidenceSha256:sha256}),releaseValid,'release cannot consume energy');
type CloseEvent=Decoded<typeof legacyClose>&{planSha256?:string;evidenceSha256?:string};
const close=(v:unknown,p='close'):CloseEvent=>Object.hasOwn(record(v,p),'planSha256')?boundClose(v,p):legacyClose(v,p);
const capacityIncrease=object({type:enumeration(['increase-capacity']),upgradeId:id,unit,quantity:positive});
function event(input:unknown,path='event'){
  const r=record(input,path);
  if(r.type==='increase-capacity')return capacityIncrease(input,path);
  if(r.type==='register-contract')return registerContract(input,path);
  if(r.type==='purchase')return purchase(input,path);
  if(r.type==='reserve')return reserve(input,path);
  if(r.type==='close')return close(input,path);
  return fail('unknown inventory event');
}
const book=object({schemaVersion:version1,revision:integer,capacity:amounts,contracts:distinct(list(decodeEnergyContract,0,10000),c=>c.id),events:list(event,0,10000)});
type Book=Decoded<typeof book>;
type Event=Decoded<typeof event>;
type Source=Decoded<typeof source>;
type Allocation={lotId:string;unit:Unit;quantity:string};
type Consumption=Allocation&{costMinor:string};
type Lot={id:string;unit:Unit;original:bigint;cost:bigint;used:bigint;reserved:bigint;source:Source};
type Reservation={id:string;allocations:Allocation[];closed:null|{outcome:'consumed'|'released';consumed:Consumption[];totalCostMinor:string}};
export type EnergyBook=ReadonlyTree<Book>;
const command=object({expectedRevision:integer,event});
const orderedAmounts=<T extends {unit:Unit}>(a:T[])=>a.sort((x,y)=>order(x.unit,y.unit));
function canonical(s:Book){
  orderedAmounts(s.capacity);s.contracts.sort((a,b)=>order(a.id,b.id));
  for(const e of s.events){if(e.type==='reserve')orderedAmounts(e.requirements);if(e.type==='close')orderedAmounts(e.actual);}
  return s;
}
function replay(input:unknown){
  const s=canonical(book(input));
  if(s.revision!==s.events.length)fail('revision does not match event history');
  const capacities=new Map(s.capacity.map(x=>[x.unit,BigInt(x.quantity)]));
  const stock=new Map<Unit,bigint>(),upgrades=new Set<string>();
  const contracts=new Map(s.contracts.map(c=>[c.id,{terms:c,drawn:0n}]));
  for(const c of s.contracts)if(c.remainingQuantity!==c.quantity)fail('opening contract must have full unused quantity');
  const lots=new Map<string,Lot>(),reservations=new Map<string,Reservation>(),planned=new Map<string,string>();
  const unitLots=new Map<Unit,Lot[]>();
  for(const e of s.events){
    if(e.type==='increase-capacity'){
      if(upgrades.has(e.upgradeId))fail('duplicate capacity upgrade');
      const next=(capacities.get(e.unit)??0n)+BigInt(e.quantity);qty(next);
      capacities.set(e.unit,next);upgrades.add(e.upgradeId);
    }else if(e.type==='register-contract'){
      const c=e.contract;
      if(contracts.has(c.id))fail('duplicate energy contract');
      if(c.remainingQuantity!==c.quantity)fail('new contract must have full unused quantity');
      if(contracts.size>=10000)fail('contract count limit');
      contracts.set(c.id,{terms:c,drawn:0n});
    }else if(e.type==='purchase'){
      if(lots.has(e.lotId))fail('duplicate energy lot');
      const n=BigInt(e.energy.quantity),u=e.energy.unit,cap=capacities.get(u)??0n,onHand=stock.get(u)??0n;
      if(onHand+n>cap)fail('inventory capacity exceeded');
      let cost:bigint;
      const p=BigInt(e.source.priceMinor),den=BigInt(e.source.priceQuantity);
      if(e.source.kind==='contract'){
        const c=contracts.get(e.source.contractId!)??fail('unknown energy contract');
        if(c.terms.unit!==u||c.terms.totalPriceMinor!==e.source.priceMinor||c.terms.quantity!==e.source.priceQuantity)fail('locked contract terms mismatch');
        if(c.drawn+n>den)fail('contract coverage exceeded');
        cost=(c.drawn+n)*p/den-c.drawn*p/den;c.drawn+=n;
      }else cost=ceil(n*p,den);
      money(cost);
      if(cost>BigInt(e.availableCashMinor))fail('insufficient purchase cash');
      const lot:Lot={id:e.lotId,unit:u,original:n,cost,used:0n,reserved:0n,source:e.source};
      lots.set(lot.id,lot);const group=unitLots.get(u)??[];group.push(lot);unitLots.set(u,group);stock.set(u,onHand+n);
    }else if(e.type==='reserve'){
      if(reservations.has(e.reservationId))fail('duplicate reservation');
      const allocations:Allocation[]=[];
      for(const a of e.requirements){
        let remaining=BigInt(a.quantity);
        for(const l of unitLots.get(a.unit)??[]){
          const take=min(remaining,l.original-l.used-l.reserved);
          if(take>0n){l.reserved+=take;allocations.push({lotId:l.id,unit:l.unit,quantity:qty(take)});remaining-=take;}
          if(remaining===0n)break;
        }
        if(remaining!==0n)fail('insufficient free energy');
      }
      reservations.set(e.reservationId,{id:e.reservationId,allocations,closed:null});if(e.planSha256!==undefined)planned.set(e.reservationId,e.planSha256);
    }else{
      const r=reservations.get(e.reservationId)??fail('unknown reservation');
      if(r.closed)fail('reservation already closed');
      if(planned.get(e.reservationId)!==e.planSha256)fail('energy reservation plan mismatch');
      const pending=new Map(e.actual.map(a=>[a.unit,BigInt(a.quantity)]));
      const consumed:Consumption[]=[];let total=0n;
      for(const a of r.allocations){
        const l=lots.get(a.lotId)!,reserved=BigInt(a.quantity),remaining=pending.get(a.unit)??0n,n=min(remaining,reserved);
        l.reserved-=reserved;
        if(n>0n){
          // Cumulative carrying cost allocation: all paise eventually recognized,
          // even if a lot is split among many differently ordered reservations.
          const cost=(l.used+n)*l.cost/l.original-l.used*l.cost/l.original;
          l.used+=n;stock.set(l.unit,stock.get(l.unit)!-n);pending.set(a.unit,remaining-n);total+=cost;
          consumed.push({lotId:l.id,unit:l.unit,quantity:qty(n),costMinor:money(cost)});
        }
      }
      if([...pending.values()].some(n=>n!==0n))fail('actual draw exceeds reserved energy');
      r.closed={outcome:e.outcome,consumed,totalCostMinor:money(total)};
    }
  }
  const lotView=[...lots.values()].map(l=>({lot:decodeEnergyLot({id:l.id,energy:{unit:l.unit,quantity:qty(l.original-l.used)},reservedQuantity:qty(l.reserved),costMinor:money(l.cost-l.used*l.cost/l.original)}),originalQuantity:qty(l.original),originalCostMinor:money(l.cost),consumedQuantity:qty(l.used),consumedCostMinor:money(l.used*l.cost/l.original),source:l.source}));
  const contractView=[...contracts.values()].sort((a,b)=>order(a.terms.id,b.terms.id)).map(c=>decodeEnergyContract({...c.terms,remainingQuantity:qty(BigInt(c.terms.quantity)-c.drawn)}));
  const inventory=[...capacities].sort((a,b)=>order(a[0],b[0])).map(([unit,capacity])=>({unit,quantity:qty(capacity)})).map(c=>{
    const group=unitLots.get(c.unit)??[],reserved=group.reduce((n,l)=>n+l.reserved,0n),onHand=stock.get(c.unit)??0n;
    const carryingCost=group.reduce((n,l)=>n+l.cost-l.used*l.cost/l.original,0n);
    return {unit:c.unit,capacity:c.quantity,onHand:qty(onHand),reserved:qty(reserved),available:qty(onHand-reserved),carryingCostMinor:money(carryingCost)};
  });
  return {book:s,view:{revision:s.revision,inventory,lots:lotView,contracts:contractView,reservations:[...reservations.values()]}};
}
/** Opening contracts are immutable full coverage terms. R24 may add a separate
 * authoritative contract acquisition lifecycle, not rewrite existing terms. */
export function createEnergyBook(capacity:unknown,contracts:unknown=[]):EnergyBook{
  return decodeEnergyBook({schemaVersion:1,revision:0,capacity,contracts,events:[]});
}
export function decodeEnergyBook(input:unknown):EnergyBook{return freeze(replay(input).book);}
export function inspectEnergyBook(input:unknown){return freeze(replay(input).view);}
/** E10 pure revision-checked event transition. Replay derives FIFO reserved
 * slices, actual cost, unused release, contract draw and stock; no cash mutation.
 * Caller supplies trusted locked spot rate/current cash and R34/R39 CAS.
 * No replay pruning yet; fails closed at 10k events. */
function appendEnergyEvent(input:unknown,q:Decoded<typeof command>):EnergyBook{
  const s=replay(input).book;
  if(s.revision!==q.expectedRevision)fail('STALE_ENERGY_REVISION');
  s.events.push(q.event);s.revision++;
  return decodeEnergyBook(s);
}
export function applyEnergyEvent(input:unknown,cmd:unknown):EnergyBook{
  const q=command(cmd);
  if(q.event.type==='increase-capacity')fail('capacity upgrade requires market authority');
  if((q.event.type==='reserve'||q.event.type==='close')&&q.event.planSha256!==undefined)fail('bound event requires TripEnergyPlan');
  return appendEnergyEvent(input,q);
}

/** C14: explicitly supplied speed response, maximum load factor, route-specific
 * grade and time envelopes. All are scenario inputs, not real-world calibration.
 * Bands are inclusive upper speed thresholds; canonical order is ascending. */
const band=object({maxSpeedKmh:speedKmh,speedFactorBps:factor});
const factorRow=object({edgeId:id,maxLoadFactorBps:factor,gradeFactorBps:factor,speedBands:distinct(list(band,1,128),b=>b.maxSpeedKmh),maxRunningS:seconds,maxIdleS:seconds,idleQuantityPerHour:energyQuantity,auxQuantityPerHour:energyQuantity,maxRegenBps:basisPoints});
const planInput=object({schemaVersion:version1,tripId:id,trainId:id,calibrationId:id,segments:list(factorRow,1,100000)});
const observation=object({edgeId:id,mode,distanceM:metres,runningS:seconds,idleS:seconds,loadFactorBps:factor,requestedRegenWh:energyQuantity});
const evidence=object({outcome:enumeration(['completed','cancelled']),segments:list(observation,0,100000)});
const planCommand=object({expectedRevision:integer,planSha256:sha256});
type PlanStep=Decoded<typeof factorRow>&{mode:Decoded<typeof mode>;distanceM:number;minRunningS:number;minTurnIdleS:number;speedLimitKmh:number};
type PlanBody=ReadonlyTree<{schemaVersion:1;tripId:string;trainId:string;calibrationId:string;catalog:CatalogReference;graphSha256:string;requestSha256:string;routeSnapshotSha256:string;segments:PlanStep[];requirements:ReturnType<typeof estimateEnergy>['energy']}>;
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const energyInput=(s:ReadonlyTree<PlanStep>,distanceM:number,runningS:number,idleS:number,loadFactorBps:number,speedFactorBps:number,requestedRegenWh:string)=>({
 mode:s.mode,distanceM,runningS,idleS,loadFactorBps,gradeFactorBps:s.gradeFactorBps,speedFactorBps,
 idleQuantityPerHour:s.idleQuantityPerHour,auxQuantityPerHour:s.auxQuantityPerHour,requestedRegenWh,maxRegenBps:s.maxRegenBps
});
const withinSpeed=(distanceM:number,runningS:number,kmh:number)=>BigInt(distanceM)*18n<=BigInt(runningS)*BigInt(kmh)*5n;
/** Read-only plan derived from trusted catalogue, canonical route and explicit
 * supplied engineering parameters. Reserve worst-case gross within this finite
 * envelope; actual use credits only bounded regeneration. No new inventory.
 * The authoritative dispatch caller supplies the plan digest and trusted movement
 * evidence, persists it with CAS and journal, and re-prepares it on restoration.
 * This API is a bounded candidate, not production calibration or telemetry. */
export class TripEnergyPlan {
 readonly #catalog:RollingStockCatalog;
 readonly #body:PlanBody;
 readonly #hash:string;
 private constructor(catalog:RollingStockCatalog,body:PlanBody,hash:string){this.#catalog=catalog;this.#body=body;this.#hash=hash;Object.freeze(this);}
 get snapshot(){return this.#body;}
 get sha256(){return this.#hash;}
 static async prepare(catalog:RollingStockCatalog,graph:RailGraph,request:unknown,route:unknown,reference:unknown,input:unknown):Promise<TripEnergyPlan>{
  if(!(catalog instanceof RollingStockCatalog)||!(graph instanceof RailGraph))fail('validated graph/catalogue required');
  const p=planInput(input),q=canonicalRequest(request),entry=catalog.resolve(reference),ref=catalog.reference(entry.model.id);
  const profile=catalog.profile(ref);
  if(await profileHash(profile)!==q.trainProfileSha256)fail('route profile does not match catalogue');
  const r=await validateRouteSnapshot(graph,q,route);
  if(p.segments.length!==r.steps.length)fail('exact route segment factor count required');
  const compat=new RailCompatibility(graph,q.profile,q.policy);
  let previous:unknown;
  const segments:PlanStep[]=r.steps.map((s,i)=>{
   const f=p.segments[i];if(f.edgeId!==s.edgeId)fail('energy factor edge mismatch');
   const traversal={edgeId:s.edgeId,from:s.from,to:s.to,operating:s.operating};
   const accepted=previous===undefined?compat.evaluateEdge(traversal):compat.evaluateTurn({incoming:previous,outgoing:traversal});previous=traversal;
   if(!accepted.ok)return fail('route energy compatibility rejected');
   f.speedBands.sort((a,b)=>a.maxSpeedKmh-b.maxSpeedKmh);
   if(f.speedBands[f.speedBands.length-1].maxSpeedKmh<accepted.speedLimitKmh)fail('speed bands do not cover route limit');
   if(f.maxRunningS<s.travelS||f.maxIdleS<s.turnPenaltyS)fail('energy envelope below required route duration');
   if(s.operating.mode!=='electric'&&f.maxRegenBps!==0)fail('non-electric regen policy');
   return {...f,mode:s.operating.mode,distanceM:s.distanceM,minRunningS:s.travelS,minTurnIdleS:s.turnPenaltyS,speedLimitKmh:accepted.speedLimitKmh};
  });
  const requirements=estimateEnergy(catalog,ref,segments.map(s=>energyInput(s,s.distanceM,s.maxRunningS,s.maxIdleS,s.maxLoadFactorBps,Math.max(...s.speedBands.map(b=>b.speedFactorBps)),'0'))).energy;
  const body=freeze({schemaVersion:1 as const,tripId:p.tripId,trainId:p.trainId,calibrationId:p.calibrationId,catalog:ref,graphSha256:graph.graphSha256,requestSha256:await digest(q),routeSnapshotSha256:await digest(r),segments,requirements});
  return new TripEnergyPlan(catalog,body,await digest(body));
 }
 #checkHash(h:string){if(h!==this.#hash)fail('STALE_ENERGY_PLAN');}
 reserve(input:unknown,cmd:unknown):EnergyBook{
  const q=planCommand(cmd);this.#checkHash(q.planSha256);
  return appendEnergyEvent(input,command({expectedRevision:q.expectedRevision,event:{type:'reserve',reservationId:this.#body.tripId,requirements:this.#body.requirements,planSha256:this.#hash}}));
 }
 async measure(input:unknown){
  const e=evidence(input),steps=this.#body.segments;
  if(e.segments.length>steps.length)fail('energy evidence exceeds route');
  const inputs=e.segments.map((x,i)=>{
   const s=steps[i];if(x.edgeId!==s.edgeId||x.mode!==s.mode)fail('actual energy route or traction mismatch');
   if(x.distanceM>s.distanceM||x.runningS>s.maxRunningS||x.idleS>s.maxIdleS||x.loadFactorBps>s.maxLoadFactorBps)fail('actual energy exceeds locked envelope');
   if(i<e.segments.length-1&&x.distanceM!==s.distanceM)fail('actual energy must be a contiguous prefix');
   if(x.distanceM===0&&(x.runningS!==0||x.idleS===0||x.requestedRegenWh!=='0'))fail('invalid stationary energy evidence');
   if(x.distanceM>0&&(x.runningS===0||!withinSpeed(x.distanceM,x.runningS,s.speedLimitKmh)||x.idleS<s.minTurnIdleS))fail('actual movement speed or turn time invalid');
   const band=s.speedBands.find(b=>withinSpeed(x.distanceM,x.runningS,b.maxSpeedKmh))??fail('uncovered actual speed');
   return energyInput(s,x.distanceM,x.runningS,x.idleS,x.loadFactorBps,band.speedFactorBps,x.requestedRegenWh);
  });
  const complete=e.segments.length===steps.length&&e.segments.every((x,i)=>x.distanceM===steps[i].distanceM);
  if((e.outcome==='completed')!==complete)fail('actual outcome and route completion mismatch');
  const result=inputs.length?estimateEnergy(this.#catalog,this.#body.catalog,inputs):freeze({segments:[],energy:[]});
  const required=new Map(this.#body.requirements.map(a=>[a.unit,BigInt(a.quantity)]));
  for(const a of result.energy)if(BigInt(a.quantity)>(required.get(a.unit)??0n))fail('actual draw exceeds locked reserve');
  const outcome=e.segments.length?'consumed' as const:'released' as const;
  return freeze({planSha256:this.#hash,evidenceSha256:await digest({planSha256:this.#hash,evidence:e}),outcome,actual:result.energy,segments:result.segments});
 }
 #reservation(input:unknown){
  const s=decodeEnergyBook(input),r=s.events.find(x=>x.type==='reserve'&&x.reservationId===this.#body.tripId);
  if(!r||r.type!=='reserve'||r.planSha256!==this.#hash||!same(r.requirements,this.#body.requirements))fail('locked energy reservation missing or mismatched');
  return s;
 }
 async settle(input:unknown,cmd:unknown,actualEvidence:unknown):Promise<EnergyBook>{
  const q=planCommand(cmd);this.#checkHash(q.planSha256);const s=this.#reservation(input);
  if(s.revision!==q.expectedRevision)fail('STALE_ENERGY_REVISION');
  const m=await this.measure(actualEvidence);
  return appendEnergyEvent(s,command({expectedRevision:q.expectedRevision,event:{type:'close',reservationId:this.#body.tripId,outcome:m.outcome,actual:m.actual,planSha256:m.planSha256,evidenceSha256:m.evidenceSha256}}));
 }
 /** Independent restore reconciliation against trusted plan and actual evidence.
  * Book consistency alone is not authentication of a locally editable save. */
 async verifySettlement(input:unknown,actualEvidence:unknown){
  const s=this.#reservation(input),m=await this.measure(actualEvidence);
  const closed=s.events.find(x=>x.type==='close'&&x.reservationId===this.#body.tripId);
  if(!closed||closed.type!=='close'||closed.planSha256!==this.#hash||closed.evidenceSha256!==m.evidenceSha256||closed.outcome!==m.outcome||!same(closed.actual,m.actual))fail('energy settlement evidence mismatch');
  const receipt=inspectEnergyBook(s).reservations.find(x=>x.id===this.#body.tripId)?.closed??fail('energy settlement receipt missing');
  return freeze({...m,receipt});
 }
}
