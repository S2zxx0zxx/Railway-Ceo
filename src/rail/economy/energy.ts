// R23: deterministic game-energy contracts; no real-world coefficients supplied.
import { decodeEnergyAmount, decodeEnergyContract, decodeEnergyLot } from '../../domain/models';
import { integer, minor, energyQuantity, metres, seconds, basisPoints, speedKmh } from '../../domain/units';
import { object, list, distinct, enumeration, id, refine, nullable, record, version1, sha256, type Decoded } from '../../domain/validation';
import { RollingStockCatalog, type CatalogReference } from '../catalog';
import { RailGraph, type ReadonlyTree } from '../graph';
import { RailCompatibility } from '../compatibility';
import { canonicalRequest, profileHash, digest } from '../routing';
import { validateRouteSnapshot } from '../quotes';
import { appendTrustedArray,trustAndFreeze } from '../authenticated-state';
import { continuousElectricEnergy } from '../movement/continuous-electric';
import { continuousDieselConsumption,wheelWorkPrefix } from '../movement/continuous-work';
import {
  compactAppendLog,
  DOMAIN_COMPACT_TRIGGER,
  DOMAIN_MAX_LIST_SIZE,
  verifyDomainArchive,
  type DomainArchive,
} from '../domain-checkpoint';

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
function freeze<T>(v:T):ReadonlyTree<T>{return trustAndFreeze(v) as ReadonlyTree<T>;}
const segmentShape={mode,distanceM:metres,runningS:seconds,idleS:seconds,loadFactorBps:factor,gradeFactorBps:factor,idleQuantityPerHour:energyQuantity,auxQuantityPerHour:energyQuantity,requestedRegenWh:energyQuantity,maxRegenBps:basisPoints};
const legacySegment=object(segmentShape),speedSegment=object({...segmentShape,speedFactorBps:factor});
const usPerSecond=1_000_000n;
const runningMicros=(v:unknown,p?:string)=>integer(v,p);
const preciseSegment=object({...segmentShape,speedFactorBps:factor,runningUs:runningMicros});
type TimeEvidence={runningS:number;runningUs?:number};
const asRunningUs=(v:TimeEvidence)=>{
  if(v.runningUs===undefined)return BigInt(v.runningS)*usPerSecond;
  if(ceil(BigInt(v.runningUs),usPerSecond)!==BigInt(v.runningS))fail('inconsistent running-time units');
  return BigInt(v.runningUs);
};
const segment=(v:unknown,p='segment'):Decoded<typeof speedSegment>&{runningUs?:number}=>{
  const r=record(v,p);
  if(Object.hasOwn(r,'runningUs'))return preciseSegment(v,p);
  return Object.hasOwn(r,'speedFactorBps')?speedSegment(v,p):{...legacySegment(v,p),speedFactorBps:10000};
};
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
    const movingUs=asRunningUs(s),idleUs=BigInt(s.idleS)*usPerSecond;
    if(s.distanceM>0&&movingUs===0n)fail('moving segment requires running time');
    if(s.mode!=='electric'&&(s.requestedRegenWh!=='0'||s.maxRegenBps!==0))fail('regeneration requires electric mode');
    const traction=ceil(BigInt(nominal.quantityPerKm)*BigInt(s.distanceM)*BigInt(s.loadFactorBps)*BigInt(s.gradeFactorBps)*BigInt(s.speedFactorBps),1000000000000000n);
    const aux=ceil(BigInt(s.idleQuantityPerHour)*idleUs+BigInt(s.auxQuantityPerHour)*(movingUs+idleUs),3600n*usPerSecond);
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
const version2=(v:unknown,p='schemaVersion'):2=>v===2?2:fail('unsupported schema version');
const archiveSegmentShape=object({
  segmentIndex:integer,
  startOffset:integer,
  endOffset:integer,
  count:integer,
  prevSegmentSha256:sha256,
  entriesSha256:sha256,
  stateDigest:sha256,
  checkpointSha256:sha256,
  entries:list(event,1,DOMAIN_MAX_LIST_SIZE),
});
const archiveShape=object({
  segments:list(archiveSegmentShape,0,DOMAIN_MAX_LIST_SIZE),
  totalArchivedCount:integer,
  tailSegmentSha256:sha256,
});
const bookV1=object({schemaVersion:version1,revision:integer,capacity:amounts,contracts:distinct(list(decodeEnergyContract,0,DOMAIN_MAX_LIST_SIZE),c=>c.id),events:list(event,0,DOMAIN_MAX_LIST_SIZE)});
const bookV2=object({schemaVersion:version2,revision:integer,capacity:amounts,contracts:distinct(list(decodeEnergyContract,0,DOMAIN_MAX_LIST_SIZE),c=>c.id),events:list(event,0,DOMAIN_MAX_LIST_SIZE),archive:archiveShape});
type Book=(Decoded<typeof bookV1>|Decoded<typeof bookV2>)&{archive?:DomainArchive<Event>};
const book=(input:unknown,path='energy book'):Book=>{
  const r=record(input,path);
  return r.schemaVersion===2?bookV2(input,path):bookV1(input,path);
};
type Event=Decoded<typeof event>;
type Source=Decoded<typeof source>;
type Allocation={lotId:string;unit:Unit;quantity:string};
type Consumption=Allocation&{costMinor:string};
type Lot={id:string;unit:Unit;original:bigint;cost:bigint;used:bigint;reserved:bigint;source:Source};
type ContractEntry={terms:Decoded<typeof decodeEnergyContract>;drawn:bigint};
type Reservation={id:string;allocations:Allocation[];closed:null|{outcome:'consumed'|'released';consumed:Consumption[];totalCostMinor:string}};
export type EnergyBook=ReadonlyTree<Book>;
const command=object({expectedRevision:integer,event});
const orderedAmounts=<T extends {unit:Unit}>(a:T[])=>a.sort((x,y)=>order(x.unit,y.unit));
function canonicalEvent(e:Event):Event{
  if(e.type==='reserve')orderedAmounts(e.requirements);
  else if(e.type==='close')orderedAmounts(e.actual);
  return e;
}
function canonical(s:Book){
  orderedAmounts(s.capacity);s.contracts.sort((a,b)=>order(a.id,b.id));
  if(s.archive)for(const seg of s.archive.segments)for(const e of seg.entries)canonicalEvent(e);
  for(const e of s.events)canonicalEvent(e);
  return s;
}
interface EnergyLedger{
  book:EnergyBook;
  capacities:Map<Unit,bigint>;
  stock:Map<Unit,bigint>;
  upgrades:Set<string>;
  contracts:Map<string,ContractEntry>;
  lots:Map<string,Lot>;
  reservations:Map<string,Reservation>;
  activeReservations:number;
  planned:Map<string,string>;
  unitLots:Map<Unit,string[]>;
  reserveEvents:Map<string,ReserveEvent>;
  closeEvents:Map<string,CloseEvent>;
  cachedView?:ReadonlyTree<{
    revision:number;
    inventory:ReturnType<typeof buildInventoryView>;
    lots:ReturnType<typeof buildLotView>;
    contracts:ReturnType<typeof buildContractView>;
    reservations:Reservation[];
  }>;
}
function buildLotView(lots:Map<string,Lot>){
  return [...lots.values()].map(l=>({lot:decodeEnergyLot({id:l.id,energy:{unit:l.unit,quantity:qty(l.original-l.used)},reservedQuantity:qty(l.reserved),costMinor:money(l.cost-l.used*l.cost/l.original)}),originalQuantity:qty(l.original),originalCostMinor:money(l.cost),consumedQuantity:qty(l.used),consumedCostMinor:money(l.used*l.cost/l.original),source:l.source}));
}
function buildContractView(contracts:Map<string,ContractEntry>){
  return [...contracts.values()].sort((a,b)=>order(a.terms.id,b.terms.id)).map(c=>decodeEnergyContract({...c.terms,remainingQuantity:qty(BigInt(c.terms.quantity)-c.drawn)}));
}
function buildInventoryView(capacities:Map<Unit,bigint>,stock:Map<Unit,bigint>,lots:Map<string,Lot>,unitLots:Map<Unit,string[]>){
  return [...capacities].sort((a,b)=>order(a[0],b[0])).map(([u,capacity])=>({unit:u,quantity:qty(capacity)})).map(c=>{
    const group=(unitLots.get(c.unit)??[]).map(id=>lots.get(id)!),reserved=group.reduce((n,l)=>n+l.reserved,0n),onHand=stock.get(c.unit)??0n;
    const carryingCost=group.reduce((n,l)=>n+l.cost-l.used*l.cost/l.original,0n);
    return {unit:c.unit,capacity:c.quantity,onHand:qty(onHand),reserved:qty(reserved),available:qty(onHand-reserved),carryingCostMinor:money(carryingCost)};
  });
}
interface EnergyDelta{
  parent:EnergyNode;
  capacities:Map<Unit,bigint>;
  stock:Map<Unit,bigint>;
  unitLots:Map<Unit,string[]>;
  activeReservations:number;
  upgradesAdded?:string;
  contracts?:Map<string,ContractEntry>;
  lots?:Map<string,Lot>;
  reservations?:Map<string,Reservation>;
  planned?:Map<string,string>;
  reserveEvents?:Map<string,ReserveEvent>;
  closeEvents?:Map<string,CloseEvent>;
}
interface EnergyLineageStep{
  prevId:number;
  event:Event;
}
let nextEnergyLineageId=1;
const energyLineageIds=new WeakMap<object,number>();
function energyLineageId(book:object):number{
  let id2=energyLineageIds.get(book);
  if(id2===undefined){id2=nextEnergyLineageId++;energyLineageIds.set(book,id2);}
  return id2;
}
interface EnergyNode{
  ledger?:EnergyLedger;
  delta?:EnergyDelta;
  book:EnergyBook;
  depth:number;
  lineageTrail?:readonly EnergyLineageStep[];
}
const trustedEnergyNodes=new WeakMap<object,EnergyNode>();
export function diffEnergySince(older:EnergyBook,newer:EnergyBook):readonly Event[]|null{
  if(older===newer)return [];
  const node=trustedEnergyNodes.get(newer);
  if(!node?.lineageTrail)return null;
  const olderId=energyLineageIds.get(older);
  if(olderId===undefined)return null;
  const events:Event[]=[];
  for(const step of node.lineageTrail){
    events.push(step.event);
    if(step.prevId===olderId)return events;
  }
  return null;
}
function lookupNodeMap<K,V>(
  node:EnergyNode,
  pickDelta:(d:EnergyDelta)=>Map<K,V>|undefined,
  pickBase:(l:EnergyLedger)=>Map<K,V>,
  key:K,
):V|undefined{
  let cur:EnergyNode|undefined=node;
  while(cur){
    if(cur.ledger)return pickBase(cur.ledger).get(key);
    const m=cur.delta?pickDelta(cur.delta):undefined;
    if(m&&m.has(key))return m.get(key);
    cur=cur.delta?.parent;
  }
  return undefined;
}
function lookupNodeUpgrade(node:EnergyNode,upgradeId:string):boolean{
  let cur:EnergyNode|undefined=node;
  while(cur){
    if(cur.ledger)return cur.ledger.upgrades.has(upgradeId);
    if(cur.delta?.upgradesAdded===upgradeId)return true;
    cur=cur.delta?.parent;
  }
  return false;
}
function currentNodeCapacities(node:EnergyNode):Map<Unit,bigint>{return node.ledger?node.ledger.capacities:node.delta!.capacities;}
function currentNodeStock(node:EnergyNode):Map<Unit,bigint>{return node.ledger?node.ledger.stock:node.delta!.stock;}
function currentNodeUnitLots(node:EnergyNode):Map<Unit,string[]>{return node.ledger?node.ledger.unitLots:node.delta!.unitLots;}
function currentNodeActiveRes(node:EnergyNode):number{return node.ledger?node.ledger.activeReservations:node.delta!.activeReservations;}
function validateAndStepDelta(node:EnergyNode,e:Event):Omit<EnergyDelta,'parent'>{
  const capacities=new Map(currentNodeCapacities(node));
  const stock=new Map(currentNodeStock(node));
  const unitLots=new Map(currentNodeUnitLots(node));
  const delta:Omit<EnergyDelta,'parent'>={capacities,stock,unitLots,activeReservations:currentNodeActiveRes(node)};
  if(e.type==='increase-capacity'){
    if(lookupNodeUpgrade(node,e.upgradeId))fail('duplicate capacity upgrade');
    const next=(capacities.get(e.unit)??0n)+BigInt(e.quantity);qty(next);
    capacities.set(e.unit,next);
    delta.upgradesAdded=e.upgradeId;
  }else if(e.type==='register-contract'){
    const c=e.contract;
    if(lookupNodeMap(node,d=>d.contracts,l=>l.contracts,c.id))fail('duplicate energy contract');
    if(c.remainingQuantity!==c.quantity)fail('new contract must have full unused quantity');
    delta.contracts=new Map([[c.id,{terms:c,drawn:0n}]]);
  }else if(e.type==='purchase'){
    if(lookupNodeMap(node,d=>d.lots,l=>l.lots,e.lotId))fail('duplicate energy lot');
    const n=BigInt(e.energy.quantity),u=e.energy.unit,cap=capacities.get(u)??0n,onHand=stock.get(u)??0n;
    if(onHand+n>cap)fail('inventory capacity exceeded');
    let cost:bigint;
    const p=BigInt(e.source.priceMinor),den=BigInt(e.source.priceQuantity);
    if(e.source.kind==='contract'){
      const prevC=lookupNodeMap(node,d=>d.contracts,l=>l.contracts,e.source.contractId!)??fail('unknown energy contract');
      const c={...prevC};
      if(c.terms.unit!==u||c.terms.totalPriceMinor!==e.source.priceMinor||c.terms.quantity!==e.source.priceQuantity)fail('locked contract terms mismatch');
      if(c.drawn+n>den)fail('contract coverage exceeded');
      cost=(c.drawn+n)*p/den-c.drawn*p/den;c.drawn+=n;
      delta.contracts=new Map([[c.terms.id,c]]);
    }else cost=ceil(n*p,den);
    money(cost);
    if(cost>BigInt(e.availableCashMinor))fail('insufficient purchase cash');
    const lot:Lot={id:e.lotId,unit:u,original:n,cost,used:0n,reserved:0n,source:e.source};
    delta.lots=new Map([[lot.id,lot]]);
    unitLots.set(u,[...(unitLots.get(u)??[]),lot.id]);
    stock.set(u,onHand+n);
  }else if(e.type==='reserve'){
    if(lookupNodeMap(node,d=>d.reservations,l=>l.reservations,e.reservationId))fail('duplicate reservation');
    const allocations:Allocation[]=[];
    const lots=new Map<string,Lot>();
    for(const a of e.requirements){
      let remaining=BigInt(a.quantity);
      for(const lid of unitLots.get(a.unit)??[]){
        const baseLot=lots.get(lid)??lookupNodeMap(node,d=>d.lots,l=>l.lots,lid)!;
        const avail=baseLot.original-baseLot.used-baseLot.reserved;
        const take=min(remaining,avail);
        if(take>0n){
          const l=lots.get(lid)??{...baseLot};
          l.reserved+=take;
          lots.set(lid,l);
          allocations.push({lotId:l.id,unit:l.unit,quantity:qty(take)});remaining-=take;
        }
        if(remaining===0n)break;
      }
      if(remaining!==0n)fail('insufficient free energy');
    }
    if(lots.size)delta.lots=lots;
    delta.reservations=new Map([[e.reservationId,{id:e.reservationId,allocations,closed:null}]]);
    delta.activeReservations=currentNodeActiveRes(node)+1;
    if(e.planSha256!==undefined)delta.planned=new Map([[e.reservationId,e.planSha256]]);
    delta.reserveEvents=new Map([[e.reservationId,e]]);
  }else{
    const baseRes=lookupNodeMap(node,d=>d.reservations,l=>l.reservations,e.reservationId)??fail('unknown reservation');
    if(baseRes.closed)fail('reservation already closed');
    if(lookupNodeMap(node,d=>d.planned,l=>l.planned,e.reservationId)!==e.planSha256)fail('energy reservation plan mismatch');
    const pending=new Map(e.actual.map(a=>[a.unit,BigInt(a.quantity)]));
    const consumed:Consumption[]=[];let total=0n;
    const lots=new Map<string,Lot>();
    for(const a of baseRes.allocations){
      const prevL=lots.get(a.lotId)??lookupNodeMap(node,d=>d.lots,l=>l.lots,a.lotId)!;
      const l=lots.get(a.lotId)??{...prevL};
      lots.set(a.lotId,l);
      const reserved=BigInt(a.quantity),remaining=pending.get(a.unit)??0n,n=min(remaining,reserved);
      l.reserved-=reserved;
      if(n>0n){
        const cost=(l.used+n)*l.cost/l.original-l.used*l.cost/l.original;
        l.used+=n;stock.set(l.unit,stock.get(l.unit)!-n);pending.set(a.unit,remaining-n);total+=cost;
        consumed.push({lotId:l.id,unit:l.unit,quantity:qty(n),costMinor:money(cost)});
      }
    }
    if([...pending.values()].some(n=>n!==0n))fail('actual draw exceeds reserved energy');
    if(lots.size)delta.lots=lots;
    delta.reservations=new Map([[e.reservationId,{id:baseRes.id,allocations:baseRes.allocations,closed:{outcome:e.outcome,consumed,totalCostMinor:money(total)}}]]);
    delta.activeReservations=currentNodeActiveRes(node)-1;
    delta.closeEvents=new Map([[e.reservationId,e]]);
  }
  return delta;
}
function applyDeltaToLedger(ledger:EnergyLedger,d:Omit<EnergyDelta,'parent'>){
  ledger.capacities=d.capacities;
  ledger.stock=d.stock;
  ledger.unitLots=d.unitLots;
  ledger.activeReservations=d.activeReservations;
  if(d.upgradesAdded)ledger.upgrades.add(d.upgradesAdded);
  if(d.contracts)for(const [k,v] of d.contracts)ledger.contracts.set(k,v);
  if(d.lots)for(const [k,v] of d.lots)ledger.lots.set(k,v);
  if(d.reservations)for(const [k,v] of d.reservations)ledger.reservations.set(k,v);
  if(d.planned)for(const [k,v] of d.planned)ledger.planned.set(k,v);
  if(d.reserveEvents)for(const [k,v] of d.reserveEvents)ledger.reserveEvents.set(k,v);
  if(d.closeEvents)for(const [k,v] of d.closeEvents)ledger.closeEvents.set(k,v);
}
function materializeNode(node:EnergyNode):EnergyLedger{
  if(node.ledger)return node.ledger;
  const deltas:EnergyDelta[]=[];
  let cur:EnergyNode|undefined=node;
  while(cur&&!cur.ledger){deltas.push(cur.delta!);cur=cur.delta!.parent;}
  const base=cur!.ledger!;
  const cloned:EnergyLedger={
    book:node.book,
    capacities:new Map(base.capacities),
    stock:new Map(base.stock),
    upgrades:new Set(base.upgrades),
    contracts:new Map(base.contracts),
    lots:new Map(base.lots),
    reservations:new Map(base.reservations),
    activeReservations:base.activeReservations,
    planned:new Map(base.planned),
    unitLots:new Map(base.unitLots),
    reserveEvents:new Map(base.reserveEvents),
    closeEvents:new Map(base.closeEvents),
  };
  for(let i=deltas.length-1;i>=0;i--)applyDeltaToLedger(cloned,deltas[i]);
  node.ledger=cloned;
  node.delta=undefined;
  node.depth=0;
  return cloned;
}
function applyEventInPlace(
  state:{
    capacities:Map<Unit,bigint>;
    stock:Map<Unit,bigint>;
    upgrades:Set<string>;
    contracts:Map<string,ContractEntry>;
    lots:Map<string,Lot>;
    reservations:Map<string,Reservation>;
    activeReservations:number;
    planned:Map<string,string>;
    unitLots:Map<Unit,string[]>;
    reserveEvents:Map<string,ReserveEvent>;
    closeEvents:Map<string,CloseEvent>;
  },
  e:Event,
){
  if(e.type==='increase-capacity'){
    if(state.upgrades.has(e.upgradeId))fail('duplicate capacity upgrade');
    const next=(state.capacities.get(e.unit)??0n)+BigInt(e.quantity);qty(next);
    state.capacities.set(e.unit,next);state.upgrades.add(e.upgradeId);
  }else if(e.type==='register-contract'){
    const c=e.contract;
    if(state.contracts.has(c.id))fail('duplicate energy contract');
    if(c.remainingQuantity!==c.quantity)fail('new contract must have full unused quantity');
    if(state.contracts.size>=DOMAIN_MAX_LIST_SIZE)fail('contract count limit');
    state.contracts.set(c.id,{terms:c,drawn:0n});
  }else if(e.type==='purchase'){
    if(state.lots.has(e.lotId))fail('duplicate energy lot');
    const n=BigInt(e.energy.quantity),u=e.energy.unit,cap=state.capacities.get(u)??0n,onHand=state.stock.get(u)??0n;
    if(onHand+n>cap)fail('inventory capacity exceeded');
    let cost:bigint;
    const p=BigInt(e.source.priceMinor),den=BigInt(e.source.priceQuantity);
    if(e.source.kind==='contract'){
      const c=state.contracts.get(e.source.contractId!)??fail('unknown energy contract');
      if(c.terms.unit!==u||c.terms.totalPriceMinor!==e.source.priceMinor||c.terms.quantity!==e.source.priceQuantity)fail('locked contract terms mismatch');
      if(c.drawn+n>den)fail('contract coverage exceeded');
      cost=(c.drawn+n)*p/den-c.drawn*p/den;c.drawn+=n;
    }else cost=ceil(n*p,den);
    money(cost);
    if(cost>BigInt(e.availableCashMinor))fail('insufficient purchase cash');
    const lot:Lot={id:e.lotId,unit:u,original:n,cost,used:0n,reserved:0n,source:e.source};
    state.lots.set(lot.id,lot);
    const group=state.unitLots.get(u)??[];
    group.push(lot.id);
    state.unitLots.set(u,group);
    state.stock.set(u,onHand+n);
  }else if(e.type==='reserve'){
    if(state.reservations.has(e.reservationId))fail('duplicate reservation');
    const allocations:Allocation[]=[];
    for(const a of e.requirements){
      let remaining=BigInt(a.quantity);
      for(const lid of state.unitLots.get(a.unit)??[]){
        const l=state.lots.get(lid)!;
        const avail=l.original-l.used-l.reserved;
        const take=min(remaining,avail);
        if(take>0n){
          l.reserved+=take;
          allocations.push({lotId:l.id,unit:l.unit,quantity:qty(take)});remaining-=take;
        }
        if(remaining===0n)break;
      }
      if(remaining!==0n)fail('insufficient free energy');
    }
    state.reservations.set(e.reservationId,{id:e.reservationId,allocations,closed:null});
    state.activeReservations++;
    if(e.planSha256!==undefined)state.planned.set(e.reservationId,e.planSha256);
    state.reserveEvents.set(e.reservationId,e);
  }else{
    const r=state.reservations.get(e.reservationId)??fail('unknown reservation');
    if(r.closed)fail('reservation already closed');
    if(state.planned.get(e.reservationId)!==e.planSha256)fail('energy reservation plan mismatch');
    const pending=new Map(e.actual.map(a=>[a.unit,BigInt(a.quantity)]));
    const consumed:Consumption[]=[];let total=0n;
    for(const a of r.allocations){
      const l=state.lots.get(a.lotId)!;
      const reserved=BigInt(a.quantity),remaining=pending.get(a.unit)??0n,n=min(remaining,reserved);
      l.reserved-=reserved;
      if(n>0n){
        const cost=(l.used+n)*l.cost/l.original-l.used*l.cost/l.original;
        l.used+=n;state.stock.set(l.unit,state.stock.get(l.unit)!-n);pending.set(a.unit,remaining-n);total+=cost;
        consumed.push({lotId:l.id,unit:l.unit,quantity:qty(n),costMinor:money(cost)});
      }
    }
    if([...pending.values()].some(n=>n!==0n))fail('actual draw exceeds reserved energy');
    r.closed={outcome:e.outcome,consumed,totalCostMinor:money(total)};
    state.activeReservations--;
    state.closeEvents.set(e.reservationId,e);
  }
}
function getEnergyNode(input:unknown):EnergyNode{
  if(typeof input==='object'&&input!==null){
    const hit=trustedEnergyNodes.get(input);
    if(hit)return hit;
  }
  const s=canonical(book(input));
  const archivedCount=s.schemaVersion===2?(verifyDomainArchive(s.archive),s.archive!.totalArchivedCount):0;
  if(s.revision!==archivedCount+s.events.length)fail('revision does not match event history');
  const capacities=new Map(s.capacity.map(x=>[x.unit,BigInt(x.quantity)]));
  const contracts=new Map(s.contracts.map(c=>[c.id,{terms:c,drawn:0n}]));
  for(const c of s.contracts)if(c.remainingQuantity!==c.quantity)fail('opening contract must have full unused quantity');
  const frozenBook=freeze(s);
  const state:EnergyLedger={
    book:frozenBook,
    capacities,
    stock:new Map<Unit,bigint>(),
    upgrades:new Set<string>(),
    contracts,
    lots:new Map<string,Lot>(),
    reservations:new Map<string,Reservation>(),
    activeReservations:0,
    planned:new Map<string,string>(),
    unitLots:new Map<Unit,string[]>(),
    reserveEvents:new Map<string,ReserveEvent>(),
    closeEvents:new Map<string,CloseEvent>(),
  };
  if(s.archive)for(const seg of s.archive.segments)for(const e of seg.entries)applyEventInPlace(state,e);
  for(const e of s.events)applyEventInPlace(state,e);
  const node:EnergyNode={ledger:state,book:frozenBook,depth:0};
  trustedEnergyNodes.set(frozenBook,node);
  return node;
}
function replay(input:unknown):EnergyLedger{
  return materializeNode(getEnergyNode(input));
}
function buildView(ledger:EnergyLedger){
  if(!ledger.cachedView){
    ledger.cachedView=freeze({
      revision:ledger.book.revision,
      inventory:buildInventoryView(ledger.capacities,ledger.stock,ledger.lots,ledger.unitLots),
      lots:buildLotView(ledger.lots),
      contracts:buildContractView(ledger.contracts),
      reservations:[...ledger.reservations.values()],
    });
  }
  return ledger.cachedView;
}
export function allEnergyEvents(input:EnergyBook):EnergyBook['events'][number][]{
  if(!input.archive||input.archive.segments.length===0)return [...input.events];
  const out:EnergyBook['events'][number][]=[];
  for(const seg of input.archive.segments)for(const e of seg.entries)out.push(e);
  for(const e of input.events)out.push(e);
  return out;
}
export function hasEnergyCapacityUpgrade(input:EnergyBook):boolean{
  const node=getEnergyNode(input);
  let cur:EnergyNode|undefined=node;
  while(cur){
    if(cur.ledger)return cur.ledger.upgrades.size>0;
    if(cur.delta?.upgradesAdded)return true;
    cur=cur.delta?.parent;
  }
  return false;
}
export function findEnergyReserveEvent(input:EnergyBook,reservationId:string):ReadonlyTree<ReserveEvent>|undefined{
  return lookupNodeMap(getEnergyNode(input),d=>d.reserveEvents,l=>l.reserveEvents,reservationId) as ReadonlyTree<ReserveEvent>|undefined;
}
export function findEnergyCloseEvent(input:EnergyBook,reservationId:string):ReadonlyTree<CloseEvent>|undefined{
  return lookupNodeMap(getEnergyNode(input),d=>d.closeEvents,l=>l.closeEvents,reservationId) as ReadonlyTree<CloseEvent>|undefined;
}
export function findEnergyReservation(input:EnergyBook,reservationId:string):ReadonlyTree<Reservation>|undefined{
  return lookupNodeMap(getEnergyNode(input),d=>d.reservations,l=>l.reservations,reservationId) as ReadonlyTree<Reservation>|undefined;
}
export function energyActiveReservationCount(input:EnergyBook):number{
  const node=getEnergyNode(input);
  return node.ledger?node.ledger.activeReservations:node.delta!.activeReservations;
}
export function inspectEnergySummary(input:unknown){
  const node=getEnergyNode(input);
  if(node.ledger){
    if(node.ledger.cachedView){
      const v=node.ledger.cachedView;
      return freeze({revision:v.revision,inventory:v.inventory,lots:v.lots,activeReservations:node.ledger.activeReservations});
    }
    return freeze({
      revision:node.ledger.book.revision,
      inventory:buildInventoryView(node.ledger.capacities,node.ledger.stock,node.ledger.lots,node.ledger.unitLots),
      lots:buildLotView(node.ledger.lots),
      activeReservations:node.ledger.activeReservations,
    });
  }
  const caps=currentNodeCapacities(node),stock=currentNodeStock(node),unitLots=currentNodeUnitLots(node);
  const lots=new Map<string,Lot>();
  for(const lids of unitLots.values())for(const lid of lids){
    const l=lookupNodeMap(node,d=>d.lots,l2=>l2.lots,lid);
    if(l)lots.set(lid,l);
  }
  return freeze({
    revision:node.book.revision,
    inventory:buildInventoryView(caps,stock,lots,unitLots),
    lots:buildLotView(lots),
    activeReservations:currentNodeActiveRes(node),
  });
}
export function findEnergyLotView(input:EnergyBook,lotId:string){
  const l=lookupNodeMap(getEnergyNode(input),d=>d.lots,l2=>l2.lots,lotId);
  if(!l)return undefined;
  return freeze({lot:decodeEnergyLot({id:l.id,energy:{unit:l.unit,quantity:qty(l.original-l.used)},reservedQuantity:qty(l.reserved),costMinor:money(l.cost-l.used*l.cost/l.original)}),originalQuantity:qty(l.original),originalCostMinor:money(l.cost),consumedQuantity:qty(l.used),consumedCostMinor:money(l.used*l.cost/l.original),source:l.source});
}
/** Opening contracts are immutable full coverage terms. R24 may add a separate
 * authoritative contract acquisition lifecycle, not rewrite existing terms. */
export function createEnergyBook(capacity:unknown,contracts:unknown=[]):EnergyBook{
  return decodeEnergyBook({schemaVersion:1,revision:0,capacity,contracts,events:[]});
}
export function decodeEnergyBook(input:unknown):EnergyBook{return getEnergyNode(input).book;}
export function inspectEnergyBook(input:unknown){return buildView(replay(input));}
function appendEnergyEvent(input:unknown,q:Decoded<typeof command>):EnergyBook{
  const prevNode=getEnergyNode(input),prev=prevNode.book;
  if(prev.revision!==q.expectedRevision)fail('STALE_ENERGY_REVISION');
  const cleanEvent=canonicalEvent(q.event);
  const delta=validateAndStepDelta(prevNode,cleanEvent);
  const nextEvents=appendTrustedArray(prev.events as Event[],[cleanEvent]) as Event[];
  let archive=prev.archive as DomainArchive<Event>|undefined;
  let finalEvents=nextEvents;
  let compacted=false;
  if(finalEvents.length>=DOMAIN_COMPACT_TRIGGER){
    const res=compactAppendLog(archive,finalEvents);
    if(res.compacted){archive=res.archive;finalEvents=res.tail;compacted=true;}
  }
  const nextObj:Book=archive
    ?{schemaVersion:2,revision:prev.revision+1,capacity:[...(prev.capacity as Book['capacity'])],contracts:[...(prev.contracts as Book['contracts'])],events:finalEvents,archive}
    :{schemaVersion:1,revision:prev.revision+1,capacity:[...(prev.capacity as Book['capacity'])],contracts:[...(prev.contracts as Book['contracts'])],events:finalEvents};
  const nextBook=freeze(nextObj);
  energyLineageId(nextBook);
  const trail:EnergyLineageStep[]=[{prevId:energyLineageId(prev),event:cleanEvent},...(prevNode.lineageTrail?prevNode.lineageTrail.slice(0,31):[])];
  const childNode:EnergyNode={book:nextBook,delta:{parent:prevNode,...delta},depth:prevNode.depth+1,lineageTrail:trail};
  if(compacted||childNode.depth>=256)materializeNode(childNode);
  trustedEnergyNodes.set(nextBook,childNode);
  return nextBook;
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
const enginePositive=(v:unknown,p?:string)=>integer(v,p,1);
export const decodeDieselBsfcPolicy=object({
 schemaVersion:version1, modelId:id, classification:enumeration(['CALIBRATED_GAME']), sourceSha256:sha256,
 tractionEfficiencyBps:refine(basisPoints,n=>n>0,'positive transmission efficiency required'),
 auxiliaryShaftPowerW:integer, ratedShaftPowerW:enginePositive, densityMgPerMl:enginePositive,
 zeroShaftMode:enumeration(['idle','off']), dwellMode:enumeration(['idle','off']), idleMassMgPerHour:integer,
 bsfcCurve:list(object({loadBps:basisPoints,bsfcMgPerKWh:enginePositive}),2,32),
});
const dieselRow=object({edgeId:id,runningUs:enginePositive,runningMassUg:energyQuantity});
const dieselBinding=object({policy:decodeDieselBsfcPolicy,loadFactorBps:factor,rows:list(dieselRow,1,100000)});
type DieselBinding=Decoded<typeof dieselBinding>;
type Wheel=Parameters<typeof continuousDieselConsumption>[0][number];
export function prepareBoundDieselModel(input:unknown,loadFactorBps:number,motion:readonly {edgeId:string;runningUs:number;work:Wheel}[]){
 const policy=decodeDieselBsfcPolicy(input);
 if(policy.dwellMode==='idle'&&!policy.idleMassMgPerHour)fail('missing configured dwell idle fuel rate');
 const rows=motion.map(m=>{
  const c=continuousDieselConsumption([m.work],policy);
  // Deterministic model quantization to nearest microgram per physical
  // edge. Sum in integers, and round only once to the inventory unit mL.
  const runningMassUg=integer(Math.round(c.massMg*1000),'running diesel micrograms');
  return {edgeId:m.edgeId,runningUs:m.runningUs,runningMassUg:qty(BigInt(runningMassUg))};
 });
 return freeze(dieselBinding({policy,loadFactorBps,rows}));
}
export function boundDieselRequirements(binding:ReadonlyTree<DieselBinding>,idleS:readonly number[],runningEdges=binding.rows.length,partial=0n){
 if(idleS.length>binding.rows.length)fail('diesel prefix exceeds route');
 integer(runningEdges,'diesel running prefix edge count',0,idleS.length);
 const run=binding.rows.slice(0,runningEdges).reduce((sum,row)=>sum+BigInt(row.runningMassUg),0n);
 const dwell=idleS.reduce((sum,t)=>sum+BigInt(integer(t,'diesel dwell seconds')),0n);
 const idleRate=binding.policy.dwellMode==='idle'?BigInt(binding.policy.idleMassMgPerHour)*1000n:0n;
 const use=ceil((run+partial)*3600n+idleRate*dwell,BigInt(binding.policy.densityMgPerMl)*1000n*3600n);
 return freeze(use===0n?[]:[decodeEnergyAmount({unit:'mL',quantity:qty(use)})]);
}
export const decodeContinuousElectricPolicy=object({
 schemaVersion:version1,modelId:id,classification:enumeration(['CALIBRATED_GAME']),sourceSha256:sha256,
 tractionEfficiencyBps:refine(basisPoints,n=>n>0,'positive traction efficiency required'),
 regenerationEfficiencyBps:basisPoints,maximumRegenerativeElectricalPowerW:integer,
 movingAuxiliaryPowerW:integer,stationaryAuxiliaryPowerW:integer,
 storageHeadroomJ:integer,sinkPriority:enumeration(['grid-first','storage-first']),
 edgeAllocations:list(object({edgeId:id,gridPowerW:integer,storagePowerW:integer}),1,100000),
});
const electricRow=object({
 edgeId:id,runningUs:enginePositive,grossImportNumerator:energyQuantity,brakingWheelMicroJ:energyQuantity,
 potentialRecoveryMicroJ:energyQuantity,gridExportMicroJ:energyQuantity,storageAcceptedMicroJ:energyQuantity,
});
const electricBinding=object({policy:decodeContinuousElectricPolicy,loadFactorBps:factor,rows:list(electricRow,1,100000)});
type ElectricBinding=Decoded<typeof electricBinding>;
export function prepareBoundElectricModel(input:unknown,loadFactorBps:number,motion:readonly {edgeId:string;runningUs:number;work:Wheel}[]){
 const policy=decodeContinuousElectricPolicy(input);
 if(motion.length!==policy.edgeAllocations.length||motion.some((m,i)=>m.edgeId!==policy.edgeAllocations[i].edgeId))fail('electric reception allocations do not cover the exact ordered route');
 const projected=continuousElectricEnergy(motion.map(m=>m.work),{...policy,stationaryDurationUs:0});
 return freeze(electricBinding({policy,loadFactorBps,rows:projected.rows.map((row,i)=>({...row,edgeId:motion[i].edgeId,runningUs:motion[i].runningUs}))}));
}
export function boundElectricRequirements(binding:ReadonlyTree<ElectricBinding>,idleS:readonly number[],runningEdges=binding.rows.length,partial=0n){
 if(idleS.length>binding.rows.length)fail('electric prefix exceeds route');
 integer(runningEdges,'electric running prefix edge count',0,idleS.length);
 const run=binding.rows.slice(0,runningEdges).reduce((sum,row)=>sum+BigInt(row.grossImportNumerator),0n);
 const dwell=idleS.reduce((sum,t)=>sum+BigInt(integer(t,'electric dwell seconds')),0n);
 const divisor=BigInt(binding.policy.tractionEfficiencyBps)*usPerSecond;
 const use=ceil(run+partial+BigInt(binding.policy.stationaryAuxiliaryPowerW)*dwell*divisor,3600n*divisor);
 return freeze(use===0n?[]:[decodeEnergyAmount({unit:'Wh',quantity:qty(use)})]);
}
/** Project an unposted draw. Settlement independently uses the same compiled
 * edge totals; each partial is capped at its original quantized edge total. */
export function boundEnergyProgress(binding:{diesel?:ReadonlyTree<DieselBinding>;electric?:ReadonlyTree<ElectricBinding>},
 idleS:readonly number[],completed:number,partial?:{work:Wheel;elapsedS:number}){
 const {diesel,electric}=binding;
 const wheel=partial&&partial.elapsedS>0?wheelWorkPrefix(partial.work,partial.elapsedS):undefined;
 if(diesel){
  const edge=BigInt(diesel.rows[completed]?.runningMassUg??0);
  const measured=wheel?BigInt(integer(Math.round(continuousDieselConsumption([wheel],diesel.policy).massMg*1000))):0n;
  return boundDieselRequirements(diesel,idleS,completed,measured>edge?edge:measured);
 }
 if(electric){
  const edge=BigInt(electric.rows[completed]?.grossImportNumerator??0);
  // Storage/export is booked separately; it cannot be counted as less draw.
  const measured=wheel?BigInt(continuousElectricEnergy([wheel],{...electric.policy,stationaryDurationUs:0,
   edgeAllocations:[{gridPowerW:0,storagePowerW:0}]}).rows[0].grossImportNumerator):0n;
  return boundElectricRequirements(electric,idleS,completed,measured>edge?edge:measured);
 }
 return [];
}
const planInputShape={schemaVersion:version1,tripId:id,trainId:id,calibrationId:id,segments:list(factorRow,1,100000)};
const planLegacy=object(planInputShape),planPreciseShape={...planInputShape,timeBasis:enumeration(['micros-v1'])};
const planPrecise=object(planPreciseShape),planDiesel=object({...planPreciseShape,diesel:dieselBinding}),planElectric=object({...planPreciseShape,electric:electricBinding});
const planInput=(v:unknown,p='plan'):Decoded<typeof planLegacy>&{timeBasis?:'micros-v1';diesel?:DieselBinding;electric?:ElectricBinding}=>{
 const r=record(v,p);
 return Object.hasOwn(r,'diesel')?planDiesel(v,p):Object.hasOwn(r,'electric')?planElectric(v,p):Object.hasOwn(r,'timeBasis')?planPrecise(v,p):planLegacy(v,p);
};
const observationShape={edgeId:id,mode,distanceM:metres,runningS:seconds,idleS:seconds,loadFactorBps:factor,requestedRegenWh:energyQuantity};
const observationLegacy=object(observationShape),observationPrecise=object({...observationShape,runningUs:runningMicros});
const observation=(v:unknown,p='observation'):Decoded<typeof observationLegacy>&{runningUs?:number}=>Object.hasOwn(record(v,p),'runningUs')?observationPrecise(v,p):observationLegacy(v,p);
const evidence=object({outcome:enumeration(['completed','cancelled']),segments:list(observation,0,100000)});
const planCommand=object({expectedRevision:integer,planSha256:sha256});
type PlanStep=Decoded<typeof factorRow>&{mode:Decoded<typeof mode>;distanceM:number;minRunningS:number;minTurnIdleS:number;speedLimitKmh:number};
type PlanBody=ReadonlyTree<{schemaVersion:1;timeBasis?:'micros-v1';diesel?:DieselBinding;electric?:ElectricBinding;tripId:string;trainId:string;calibrationId:string;catalog:CatalogReference;graphSha256:string;requestSha256:string;routeSnapshotSha256:string;segments:PlanStep[];requirements:ReturnType<typeof estimateEnergy>['energy']}>;
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const energyInput=(s:ReadonlyTree<PlanStep>,distanceM:number,runningS:number,idleS:number,loadFactorBps:number,speedFactorBps:number,requestedRegenWh:string)=>({
 mode:s.mode,distanceM,runningS,idleS,loadFactorBps,gradeFactorBps:s.gradeFactorBps,speedFactorBps,
 idleQuantityPerHour:s.idleQuantityPerHour,auxQuantityPerHour:s.auxQuantityPerHour,requestedRegenWh,maxRegenBps:s.maxRegenBps
});
const withinSpeed=(distanceM:number,runningUs:bigint,kmh:number)=>BigInt(distanceM)*18n*usPerSecond<=runningUs*BigInt(kmh)*5n;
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
  if(p.diesel){
   const d=p.diesel;
   if(d.policy.modelId!==ref.modelId||d.rows.length!==segments.length||segments.some((s,i)=>
    s.mode!=='diesel'||d.rows[i].edgeId!==s.edgeId||d.loadFactorBps>s.maxLoadFactorBps||
    BigInt(d.rows[i].runningUs)>BigInt(s.maxRunningS)*usPerSecond||
    !withinSpeed(s.distanceM,BigInt(d.rows[i].runningUs),s.speedLimitKmh)))fail('diesel energy model does not cover the exact physical route');
  }
  if(p.electric){
   const b=p.electric;
   let stored=0n;
   if(b.policy.modelId!==ref.modelId||b.rows.length!==segments.length||b.policy.edgeAllocations.length!==segments.length||segments.some((s,i)=>{
    const row=b.rows[i],alloc=b.policy.edgeAllocations[i],runUs=BigInt(row.runningUs);
    const brake=BigInt(row.brakingWheelMicroJ),potential=BigInt(row.potentialRecoveryMicroJ);
    const exported=BigInt(row.gridExportMicroJ),accepted=BigInt(row.storageAcceptedMicroJ);
    stored+=accepted;
    return s.mode!=='electric'||s.maxRegenBps!==0||row.edgeId!==s.edgeId||alloc.edgeId!==s.edgeId||b.loadFactorBps>s.maxLoadFactorBps||
     runUs>BigInt(s.maxRunningS)*usPerSecond||!withinSpeed(s.distanceM,runUs,s.speedLimitKmh)||
     exported+accepted>potential||potential*10000n>(brake+1n)*BigInt(b.policy.regenerationEfficiencyBps)||
     potential>BigInt(b.policy.maximumRegenerativeElectricalPowerW)*runUs||exported>BigInt(alloc.gridPowerW)*runUs||
     accepted>BigInt(alloc.storagePowerW)*runUs||stored>BigInt(b.policy.storageHeadroomJ)*usPerSecond;
   }))fail('electric energy model does not cover the exact physical route and reception bounds');
  }
  const requirements=p.electric?boundElectricRequirements(p.electric,segments.map(s=>s.maxIdleS)):p.diesel?boundDieselRequirements(p.diesel,segments.map(s=>s.maxIdleS)):estimateEnergy(catalog,ref,segments.map(s=>energyInput(s,s.distanceM,s.maxRunningS,s.maxIdleS,s.maxLoadFactorBps,Math.max(...s.speedBands.map(b=>b.speedFactorBps)),'0'))).energy;
  const body=freeze({schemaVersion:1 as const,...(p.timeBasis?{timeBasis:p.timeBasis}:{}),...(p.diesel?{diesel:p.diesel}:{}),...(p.electric?{electric:p.electric}:{}),tripId:p.tripId,trainId:p.trainId,calibrationId:p.calibrationId,catalog:ref,graphSha256:graph.graphSha256,requestSha256:await digest(q),routeSnapshotSha256:await digest(r),segments,requirements});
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
   if((x.runningUs!==undefined)!==(this.#body.timeBasis==='micros-v1'&&x.distanceM>0))fail('energy evidence time basis does not match the locked plan');
   const run=asRunningUs(x);
   if(x.distanceM>s.distanceM||x.runningS>s.maxRunningS||x.idleS>s.maxIdleS||x.loadFactorBps>s.maxLoadFactorBps)fail('actual energy exceeds locked envelope');
   if(i<e.segments.length-1&&x.distanceM!==s.distanceM)fail('actual energy must be a contiguous prefix');
   if(x.distanceM===0&&(x.runningS!==0||x.idleS===0||x.requestedRegenWh!=='0'))fail('invalid stationary energy evidence');
   if(x.distanceM>0&&(x.runningS===0||!withinSpeed(x.distanceM,run,s.speedLimitKmh)||x.idleS<s.minTurnIdleS))fail('actual movement speed or turn time invalid');
   const band=s.speedBands.find(b=>withinSpeed(x.distanceM,run,b.maxSpeedKmh))??fail('uncovered actual speed');
   return {...energyInput(s,x.distanceM,x.runningS,x.idleS,x.loadFactorBps,band.speedFactorBps,x.requestedRegenWh),...(x.runningUs===undefined?{}:{runningUs:x.runningUs})};
  });
  const complete=e.segments.length===steps.length&&e.segments.every((x,i)=>x.distanceM===steps[i].distanceM);
  if((e.outcome==='completed')!==complete)fail('actual outcome and route completion mismatch');
  const diesel=this.#body.diesel;
  if(diesel&&e.segments.some((x,i)=>x.requestedRegenWh!=='0'||x.loadFactorBps!==diesel.loadFactorBps||
    (x.distanceM>0&&(x.distanceM!==steps[i].distanceM||x.runningUs!==diesel.rows[i].runningUs))))fail('diesel evidence does not match the locked physical prefix');
  const electric=this.#body.electric;
  if(electric&&e.segments.some((x,i)=>x.requestedRegenWh!=='0'||x.loadFactorBps!==electric.loadFactorBps||
    (x.distanceM>0&&(x.distanceM!==steps[i].distanceM||x.runningUs!==electric.rows[i].runningUs))))fail('electric evidence does not match the locked physical prefix');
  const runningEdges=e.segments.filter(x=>x.distanceM>0).length;
  const result=electric?freeze({segments:[],energy:boundElectricRequirements(electric,e.segments.map(x=>x.idleS),runningEdges)}):diesel?freeze({segments:[],energy:boundDieselRequirements(diesel,e.segments.map(x=>x.idleS),e.segments.filter(x=>x.distanceM>0).length)}):
    inputs.length?estimateEnergy(this.#catalog,this.#body.catalog,inputs):freeze({segments:[],energy:[]});
  const required=new Map(this.#body.requirements.map(a=>[a.unit,BigInt(a.quantity)]));
  for(const a of result.energy)if(BigInt(a.quantity)>(required.get(a.unit)??0n))fail('actual draw exceeds locked reserve');
  const outcome=e.segments.length?'consumed' as const:'released' as const;
  const recovery=electric?electric.rows.slice(0,runningEdges):null;
  return freeze({planSha256:this.#hash,evidenceSha256:await digest({planSha256:this.#hash,evidence:e}),outcome,actual:result.energy,segments:result.segments,...(recovery?{electricRecovery:recovery}:{})});
 }
 #reservation(input:unknown){
  const node=getEnergyNode(input),r=lookupNodeMap(node,d=>d.reserveEvents,l=>l.reserveEvents,this.#body.tripId);
  if(!r||r.type!=='reserve'||r.planSha256!==this.#hash||!same(r.requirements,this.#body.requirements))fail('locked energy reservation missing or mismatched');
  return node.book;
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
  const node=getEnergyNode(s);
  const closed=lookupNodeMap(node,d=>d.closeEvents,l=>l.closeEvents,this.#body.tripId);
  if(!closed||closed.type!=='close'||closed.planSha256!==this.#hash||closed.evidenceSha256!==m.evidenceSha256||closed.outcome!==m.outcome||!same(closed.actual,m.actual))fail('energy settlement evidence mismatch');
  const receipt=lookupNodeMap(node,d=>d.reservations,l=>l.reservations,this.#body.tripId)?.closed??fail('energy settlement receipt missing');
  return freeze({...m,receipt});
 }
}
