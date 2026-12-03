// R24 E11: original seeded scenario market. All prices are game inputs, not live tariffs.
import { integer, minor, energyQuantity, seconds, basisPoints, MAX_INTEGER, MAX_DECIMAL } from '../../domain/units';
import { object, list, distinct, enumeration, id, refine, nullable, record, version1, sha256, type Decoded } from '../../domain/validation';
import { decodeEnergyBook, inspectEnergyBook, applyEnergyEvent, TripEnergyPlan, type EnergyBook } from './energy';
import { DOMAIN_MAX_LIST_SIZE } from '../domain-checkpoint';
import { isTrustedFrozen, trustAndFreeze } from '../authenticated-state';
import { digest } from '../routing';
import type { ReadonlyTree } from '../graph';

const fail=(s:string):never=>{throw new TypeError('Market: '+s);};
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
const unit=enumeration(['Wh','mL','g']);
type Unit=Decoded<typeof unit>;
const positive=refine(energyQuantity,q=>q!=='0','positive quantity required');
const positiveSeconds=refine(seconds,n=>n>0,'positive period required');
const seed=(v:unknown,p?:string)=>integer(v,p,1,4294967295);
const money=(n:bigint)=>minor(String(n));
const ceil=(n:bigint,d:bigint)=>(n+d-1n)/d;
function freeze<T>(v:T):ReadonlyTree<T>{return trustAndFreeze(v) as ReadonlyTree<T>;}
const marketRule=refine(object({unit,priceQuantity:positive,minPriceMinor:minor,meanPriceMinor:minor,maxPriceMinor:minor,initialPriceMinor:minor,reversionBps:basisPoints,shockAmplitudeMinor:minor,contractDiscountBps:basisPoints}),r=>BigInt(r.minPriceMinor)<=BigInt(r.meanPriceMinor)&&BigInt(r.meanPriceMinor)<=BigInt(r.maxPriceMinor)&&BigInt(r.minPriceMinor)<=BigInt(r.initialPriceMinor)&&BigInt(r.initialPriceMinor)<=BigInt(r.maxPriceMinor),'price bounds inconsistent');
const capacityRule=object({unit,increment:positive,maxCapacity:positive,costMinor:minor});
const consultantRule=object({unit,feeMinor:minor,durationS:positiveSeconds,extraDiscountBps:basisPoints});
const procurementPolicy=object({policyId:id,revision:refine(integer,n=>n>0,'positive revision'),electricityMode:enumeration(['prepaid-stock']),capacityUpgrades:distinct(list(capacityRule,0,3),r=>r.unit),consultants:distinct(list(consultantRule,0,3),r=>r.unit)});
const configShape={startSimS:seconds,periodS:positiveSeconds,seed,maxContractDurationS:positiveSeconds,rules:distinct(list(marketRule,1,3),r=>r.unit)};
// Scenario demand and deliverable supply indices share one normalized BPS unit.
const balanceIndex=(v:unknown,p?:string)=>integer(v,p,1,20000);
const segment=object({demandBps:balanceIndex,supplyBps:balanceIndex});
const regionalShape={unit,seasonal:list(segment,1,12),
  disruptions:distinct(list(refine(object({id,startTick:integer,endTick:integer,supplyRetainedBps:basisPoints}),d=>d.startTick>0&&d.startTick<d.endTick,'invalid disruption interval'),0,32),d=>d.id)};
const regionalCommon={regionId:id,classification:enumeration(['CALIBRATED_GAME']),seasonLengthTicks:refine(integer,n=>n>0,'positive market season')};
const regionalV1=object({schemaVersion:version1,...regionalCommon,rules:distinct(list(object(regionalShape),1,3),r=>r.unit)});
const version2=(v:unknown,p='schemaVersion'):2=>integer(v,p,2,2) as 2;
const regionalV2=object({schemaVersion:version2,...regionalCommon,rules:distinct(list(object({...regionalShape,deliveryCapacity:positive}),1,3),r=>r.unit)});
const regionalDynamics=(v:unknown,p='regionalDynamics')=>record(v,p).schemaVersion===2?regionalV2(v,p):regionalV1(v,p);
const supplierRuleShape={supplierId:id,leadTimeS:positiveSeconds,priceMultiplierBps:(v:unknown,p?:string)=>integer(v,p,5000,20000),
 shippingMinorPerPriceQuantity:minor,capacity:distinct(list(object({unit,quantity:positive}),1,3),x=>x.unit)};
const supplierRules=object(supplierRuleShape);
const regionalSupplierRule=object(regionalShape);
const dynamicSupplier=object({...supplierRuleShape,rules:distinct(list(regionalSupplierRule,1,3),x=>x.unit)});
const supplierV1=object({schemaVersion:version1,homeRegionId:id,suppliers:distinct(list(supplierRules,2,8),x=>x.supplierId)});
const supplierV2=object({schemaVersion:version2,homeRegionId:id,classification:enumeration(['CALIBRATED_GAME']),
 seasonLengthTicks:positiveSeconds,suppliers:distinct(list(dynamicSupplier,2,8),x=>x.supplierId)});
const supplierNetwork=(v:unknown,p:string)=>record(v,p).schemaVersion===2?supplierV2(v,p):supplierV1(v,p);
type Supplier=Decoded<typeof supplierRules>|Decoded<typeof dynamicSupplier>;
const legacyConfig=object(configShape),extendedConfig=object({...configShape,procurementPolicy}),
  regionalConfig=object({...configShape,regionalDynamics}),fullConfig=object({...configShape,procurementPolicy,regionalDynamics});
type Config=Decoded<typeof legacyConfig>&{procurementPolicy?:Decoded<typeof procurementPolicy>;regionalDynamics?:Decoded<typeof regionalDynamics>;supplierNetwork?:ReturnType<typeof supplierNetwork>};
function config(v:unknown,p='config'):Config{
  const r=record(v,p),regional=Object.hasOwn(r,'regionalDynamics'),procurement=Object.hasOwn(r,'procurementPolicy');
  const {supplierNetwork:net,...base}=r;
  const decoded=(regional?(procurement?fullConfig:regionalConfig):(procurement?extendedConfig:legacyConfig))(base,p);
  if(net===undefined)return decoded;
  const network=supplierNetwork(net,p+'.supplierNetwork');
  if(network.suppliers.some(s=>s.supplierId===network.homeRegionId||s.capacity.some(a=>!decoded.rules.some(x=>x.unit===a.unit))))
   fail('supplier region and unit coverage mismatch');
  network.suppliers.sort((a,b)=>order(a.supplierId,b.supplierId));
  for(const r of network.suppliers){
   sortUnits(r.capacity);
   if('rules' in r){
    sortUnits(r.rules);
    if(r.rules.length!==r.capacity.length||r.rules.some((x,i)=>x.unit!==r.capacity[i].unit))fail('supplier dynamics must cover supplier units exactly');
    for(const x of r.rules){
     x.disruptions.sort((a,b)=>a.startTick-b.startTick||order(a.id,b.id));
     if(x.disruptions.some((d,i)=>i>0&&x.disruptions[i-1].endTick>d.startTick))fail('overlapping supplier market disruptions');
    }
   }
  }
  return {...decoded,supplierNetwork:network};
}
const amount=object({unit,quantity:positive});
const amounts=distinct(list(amount,0,3),a=>a.unit);
const advance=object({type:enumeration(['advance']),targetSimS:seconds});
const contractFields={type:enumeration(['contract']),contractId:id,unit,quantity:positive,expiresAtSimS:seconds};
const domesticContract=object(contractFields),remoteContract=object({...contractFields,supplierId:id});
const contract=(v:unknown,p='contract'):Decoded<typeof domesticContract>&{supplierId?:string}=>
 Object.hasOwn(record(v,p),'supplierId')?remoteContract(v,p):domesticContract(v,p);
const purchase=object({type:enumeration(['purchase']),lotId:id,unit,quantity:positive,contractId:nullable(id),availableCashMinor:minor});
const reserveShape={type:enumeration(['reserve']),reservationId:id,requirements:amounts};
const legacyReserve=object(reserveShape),boundReserve=object({...reserveShape,planSha256:sha256});
type ReserveAction=Decoded<typeof legacyReserve>&{planSha256?:string};
const reserve=(v:unknown,p='reserve'):ReserveAction=>Object.hasOwn(record(v,p),'planSha256')?boundReserve(v,p):legacyReserve(v,p);
const closeShape={type:enumeration(['close']),reservationId:id,outcome:enumeration(['consumed','released']),actual:amounts};
const releaseValid=(e:{outcome:string;actual:readonly unknown[]})=>e.outcome!=='released'||e.actual.length===0;
const legacyClose=refine(object(closeShape),releaseValid,'release cannot consume energy'),boundClose=refine(object({...closeShape,planSha256:sha256,evidenceSha256:sha256}),releaseValid,'release cannot consume energy');
type CloseAction=Decoded<typeof legacyClose>&{planSha256?:string;evidenceSha256?:string};
const close=(v:unknown,p='close'):CloseAction=>Object.hasOwn(record(v,p),'planSha256')?boundClose(v,p):legacyClose(v,p);
const prepaid=object({type:enumeration(['prepay-electricity']),contractId:id,lotId:id,quantity:positive,expiresAtSimS:seconds,availableCashMinor:minor});
const upgrade=object({type:enumeration(['upgrade-capacity']),upgradeId:id,unit,availableCashMinor:minor});
const consultant=object({type:enumeration(['hire-consultant']),consultantId:id,unit,availableCashMinor:minor});
function action(input:unknown,path='action'){
  const r=record(input,path);
  if(r.type==='prepay-electricity')return prepaid(input,path);
  if(r.type==='upgrade-capacity')return upgrade(input,path);
  if(r.type==='hire-consultant')return consultant(input,path);
  if(r.type==='advance')return advance(input,path);
  if(r.type==='contract')return contract(input,path);
  if(r.type==='purchase')return purchase(input,path);
  if(r.type==='reserve')return reserve(input,path);
  if(r.type==='close')return close(input,path);
  return fail('unknown market action');
}
const book=object({schemaVersion:version1,revision:integer,config,capacity:amounts,actions:list(action,0,DOMAIN_MAX_LIST_SIZE)});
const command=object({expectedRevision:integer,action});
type Book=Decoded<typeof book>;
type Rule=Decoded<typeof marketRule>;
type ContractTerms={id:string;unit:Unit;quantity:string;totalPriceMinor:string;issuedAtSimS:number;expiresAtSimS:number;spotPriceMinor:string;spotPriceQuantity:string;discountBps:number;supplierId?:string;readyAtSimS?:number};
export type EnergyMarketBook=ReadonlyTree<Book>;
const sortUnits=<T extends {unit:Unit}>(a:T[])=>a.sort((x,y)=>order(x.unit,y.unit));
function canonical(s:Book){
  sortUnits(s.config.rules);sortUnits(s.capacity);
  if(s.config.procurementPolicy){sortUnits(s.config.procurementPolicy.capacityUpgrades);sortUnits(s.config.procurementPolicy.consultants);}
  const regional=s.config.regionalDynamics;
  if(regional){
    sortUnits(regional.rules);
    if(regional.rules.length!==s.config.rules.length||regional.rules.some((r,i)=>r.unit!==s.config.rules[i].unit))fail('regional balance must cover market units exactly');
    for(const r of regional.rules){
      r.disruptions.sort((a,b)=>a.startTick-b.startTick||order(a.id,b.id));
      if(r.disruptions.some((d,i)=>i>0&&r.disruptions[i-1].endTick>d.startTick))fail('overlapping regional market disruptions');
    }
  }
  for(const a of s.actions){if(a.type==='reserve')sortUnits(a.requirements);if(a.type==='close')sortUnits(a.actual);}
  return s;
}
/** Version-1 xorshift32, nonzero seed, stable unit order per scheduled tick.
 * A scaled uint32 maps to a bounded signed shock; no ambient time/random.
 * Reversion uses signed truncation toward zero; final result clamps exactly. */
function nextSeed(s:number):number{
  s^=s<<13;s^=s>>>17;s^=s<<5;return s>>>0;
}
type RegionalPolicy=NonNullable<Config['regionalDynamics']>;
function regionalBalance(regional:RegionalPolicy,index:number,tick:number){
  return normalizedBalance(regional.rules[index],regional.seasonLengthTicks,tick);
}
function normalizedBalance(rule:Decoded<typeof regionalSupplierRule>,seasonLengthTicks:number,tick:number){
  const season=rule.seasonal[Math.floor(Math.max(0,tick-1)/seasonLengthTicks)%rule.seasonal.length];
  const outage=rule.disruptions.find(d=>d.startTick<=tick&&tick<d.endTick);
  return {
    demand:BigInt(season.demandBps)*10000n,
    supply:BigInt(season.supplyBps)*BigInt(outage?.supplyRetainedBps??10000),
  };
}
function deliveryTerm(c:Config,tick:number,u:Unit){
  const regional=c.regionalDynamics;
  if(regional?.schemaVersion!==2)return null;
  const index=regional.rules.findIndex(r=>r.unit===u);
  if(index<0)return null;
  const {supply}=regionalBalance(regional,index,tick);
  const cap=BigInt(regional.rules[index].deliveryCapacity)*supply/100000000n;
  return cap>MAX_DECIMAL?MAX_DECIMAL:cap;
}
function availableDelivery(c:Config,tick:number,delivered:Map<string,bigint>,u:Unit){
  const cap=deliveryTerm(c,tick,u);
  return cap===null?undefined:cap-(delivered.get(u)??0n);
}
function debitDelivery(c:Config,tick:number,delivered:Map<string,bigint>,u:Unit,quantity:string){
  const cap=deliveryTerm(c,tick,u);
  if(cap===null)return;
  const used=(delivered.get(u)??0n)+BigInt(quantity);
  if(used>cap)fail('insufficient regional delivery capacity at this market tick');
  delivered.set(u,used);
}
function deliveryView(c:Config,tick:number,delivered:Map<string,bigint>){
  const regional=c.regionalDynamics;
  if(regional?.schemaVersion!==2)return {};
  return {delivery:{regionId:regional.regionId,tick,units:regional.rules.map(r=>{
    const capacity=deliveryTerm(c,tick,r.unit)!;
    const used=delivered.get(r.unit)??0n;
    return {unit:r.unit,capacity:String(capacity),delivered:String(used),available:String(capacity-used)};
  })}};
}
function nextPrice(p:bigint,r:Rule,rng:number,tick:number,regional:Config['regionalDynamics'],index:number):bigint{
  const amp=BigInt(r.shockAmplitudeMinor),shock=BigInt(rng)*(amp*2n+1n)/4294967296n-amp;
  const lo=BigInt(r.minPriceMinor),hi=BigInt(r.maxPriceMinor),clamp=(n:bigint)=>n<lo?lo:n>hi?hi:n;
  let mean=BigInt(r.meanPriceMinor);
  if(regional){
    const {demand,supply}=regionalBalance(regional,index,tick);
    // Symmetric normalized excess demand; the target moves by at most the
    // scenario's existing shock amplitude and never escapes the price band.
    mean=clamp(mean+amp*(demand-supply)/(demand+supply));
  }
  return clamp(p+(mean-p)*BigInt(r.reversionBps)/10000n+shock);
}
function runMarketTicks(c:Config,targetSimS:number,tick:number,rng:number,prices:Map<Unit,bigint>,history:MarketRuntimeState['history']):{tick:number;rng:number}{
  const origin=BigInt(c.startSimS),period=BigInt(c.periodS);
  const targetTicks=(BigInt(targetSimS)-origin)/period;
  if(targetTicks>10000n)fail('market tick history limit');
  const last=Number(targetTicks);
  while(tick<last){
    tick++;const time=Number(origin+period*BigInt(tick));
    for(let i=0;i<c.rules.length;i++){
      const r=c.rules[i];rng=nextSeed(rng);
      const price=nextPrice(prices.get(r.unit)!,r,rng,tick,c.regionalDynamics,i);prices.set(r.unit,price);
      history[i].points.push({simTimeS:time,priceMinor:money(price)});
    }
  }
  return {tick,rng};
}
function supplierUnit(c:Config,supplierId:string,u:Unit){
 const supplier=c.supplierNetwork?.suppliers.find(s=>s.supplierId===supplierId)??fail('unknown regional supplier');
 const capacity=supplier.capacity.find(r=>r.unit===u)??fail('regional supplier does not serve this energy unit');
 return {supplier,capacity};
}
const supplierKey=(s:string,u:Unit)=>JSON.stringify([s,u]);
function supplierPeriod(c:Config,s:Supplier,quantity:string,u:Unit,tick:number,base:bigint){
 const regional=c.supplierNetwork;
 let capacity=BigInt(quantity),factor=BigInt(s.priceMultiplierBps);
 if(regional?.schemaVersion===2&&'rules' in s){
  const rule=s.rules.find(r=>r.unit===u)??fail('supplier dynamics unit unavailable');
  const {demand,supply}=normalizedBalance(rule,regional.seasonLengthTicks,tick);
  // Distinct fictional supplier calendars: bounded +/-500 bps on the
  // indicative rate; period delivery uses only physically available quota.
  factor+=500n*(demand-supply)/(demand+supply);
  const adjusted=capacity*supply/100000000n;
  capacity=adjusted>MAX_DECIMAL?MAX_DECIMAL:adjusted;
 }
 return {capacity,price:ceil(base*factor,10000n)+BigInt(s.shippingMinorPerPriceQuantity)};
}
function contractDelivery(c:Config,t:ContractTerms,tick:number,at:number,delivered:Map<string,bigint>){
 if(!t.supplierId)return availableDelivery(c,tick,delivered,t.unit);
 if(t.readyAtSimS===undefined||at<t.readyAtSimS)return 0n;
 const {supplier,capacity}=supplierUnit(c,t.supplierId,t.unit);
 return supplierPeriod(c,supplier,capacity.quantity,t.unit,tick,0n).capacity-(delivered.get(supplierKey(t.supplierId,t.unit))??0n);
}
function supplierView(c:Config,tick:number,prices:Map<Unit,bigint>,delivered:Map<string,bigint>){
 if(!c.supplierNetwork)return {};
 return {suppliers:c.supplierNetwork.suppliers.map(s=>({supplierId:s.supplierId,leadTimeS:s.leadTimeS,
  offers:s.capacity.map(a=>{const r=c.rules.find(r=>r.unit===a.unit)!;
   const {price,capacity}=supplierPeriod(c,s,a.quantity,a.unit,tick,prices.get(a.unit)!);
   return {unit:a.unit,priceQuantity:r.priceQuantity,landedIndicativePriceMinor:money(price),
    availableThisTick:String(capacity-(delivered.get(supplierKey(s.supplierId,a.unit))??0n))};
  })}))};
}
const notExpired=(atSimS:number,expiresAtSimS:number)=>atSimS<expiresAtSimS;
function contractAvailability(remainingQuantity:string,expiresAtSimS:number,atSimS:number,deliveryAvailable?:bigint){
  const status=remainingQuantity==='0'?'exhausted':notExpired(atSimS,expiresAtSimS)?'active':'expired';
  const drawableQuantity=status!=='active'?'0':deliveryAvailable!==undefined&&deliveryAvailable<BigInt(remainingQuantity)?String(deliveryAvailable):remainingQuantity;
  return {remainingQuantity,drawableQuantity,status};
}
type MarketView={
  revision:number;simTimeS:number;tick:number;rngState:number;nextUpdateSimS:number|null;secondsUntilUpdate:number|null;
  prices:{unit:Unit;priceQuantity:string;priceMinor:string}[];
  history:{unit:Unit;priceQuantity:string;points:{simTimeS:number;priceMinor:string}[]}[];
  contracts:(ContractTerms&{remainingQuantity:string;drawableQuantity:string;status:string})[];
  suppliers?:ReturnType<typeof supplierView>['suppliers'];
  delivery?:{regionId:string;tick:number;units:{unit:Unit;capacity:string;delivered:string;available:string}[]};
  energy:EnergyBook;inventory:ReturnType<typeof inspectEnergyBook>;
  procurement:{policyId:string;policyRevision:number;electricityMode:'prepaid-stock';prepaidContractIds:string[];consultants:{id:string;unit:Unit;issuedAtSimS:number;expiresAtSimS:number;extraDiscountBps:number;feeMinor:string;active:boolean}[];fees:{id:string;kind:'capacity'|'consultant';unit:Unit;atSimS:number;costMinor:string}[]}|null;
};
type MarketRuntimeState={
  rules:Map<Unit,Rule>;
  delivered:Map<string,bigint>;
  prices:Map<Unit,bigint>;
  history:{unit:Unit;priceQuantity:string;points:{simTimeS:number;priceMinor:string}[]}[];
  terms:Map<string,ContractTerms>;
  cap:Map<Unit,bigint>;
  consultants:Map<Unit,{id:string;unit:Unit;issuedAtSimS:number;expiresAtSimS:number;extraDiscountBps:number;feeMinor:string}>;
  usedConsultants:Set<string>;
  usedUpgrades:Set<string>;
  prepaidIds:Set<string>;
  fees:{id:string;kind:'capacity'|'consultant';unit:Unit;atSimS:number;costMinor:string}[];
  simTimeS:number;
  tick:number;
  rng:number;
};
type CachedMarketReplay={book:Book;view:ReadonlyTree<MarketView>;runtime:MarketRuntimeState};
const trustedMarketReplays=new WeakMap<object,CachedMarketReplay>();
function replay(input:unknown):CachedMarketReplay{
  if(isTrustedFrozen(input)){const cached=trustedMarketReplays.get(input);if(cached)return cached;}
  const s=canonical(book(input)),c=s.config;
  if(s.revision!==s.actions.length)fail('revision does not match action history');
  const rules=new Map(c.rules.map(r=>[r.unit,r]));
  const delivered=new Map<string,bigint>();
  const prices=new Map(c.rules.map(r=>[r.unit,BigInt(r.initialPriceMinor)]));
  const history=c.rules.map(r=>({unit:r.unit,priceQuantity:r.priceQuantity,points:[{simTimeS:Number(c.startSimS),priceMinor:r.initialPriceMinor}]}));
  const terms=new Map<string,ContractTerms>();
  const events:unknown[]=[];
  const policy=c.procurementPolicy,cap=new Map(s.capacity.map(x=>[x.unit,BigInt(x.quantity)]));
  const consultants=new Map<Unit,{id:string;unit:Unit;issuedAtSimS:number;expiresAtSimS:number;extraDiscountBps:number;feeMinor:string}>();
  const usedConsultants=new Set<string>(),usedUpgrades=new Set<string>(),prepaidIds=new Set<string>();
  const fees:{id:string;kind:'capacity'|'consultant';unit:Unit;atSimS:number;costMinor:string}[]=[];
  for(const r of policy?.capacityUpgrades??[])if(!rules.has(r.unit)||(cap.get(r.unit)??0n)>BigInt(r.maxCapacity))fail('invalid capacity policy');
  for(const r of policy?.consultants??[]){const base=rules.get(r.unit);if(!base||base.contractDiscountBps+r.extraDiscountBps>10000)fail('consultant discount exceeds policy bound');}
  if(policy&&!rules.has('Wh'))fail('prepaid electricity requires Wh market');
  const discountAt=(r:Rule,at:number)=>{const x=consultants.get(r.unit);return r.contractDiscountBps+(x&&notExpired(at,x.expiresAtSimS)?x.extraDiscountBps:0);};
  let simTimeS=Number(c.startSimS),tick=0,rng=c.seed;
  const tickAt=(n:number)=>BigInt(c.startSimS)+BigInt(c.periodS)*BigInt(n);
  for(const a of s.actions){
    if(a.type==='advance'){
      if(a.targetSimS<=simTimeS)fail('simulation time must strictly advance');
      const previousTick=tick;
      ({tick,rng}=runMarketTicks(c,a.targetSimS,tick,rng,prices,history));
      if(tick!==previousTick)delivered.clear();
      simTimeS=a.targetSimS;
    }else if(a.type==='upgrade-capacity'){
      const rule=policy?.capacityUpgrades.find(r=>r.unit===a.unit)??fail('capacity policy unavailable');
      if(usedUpgrades.has(a.upgradeId))fail('duplicate capacity upgrade');
      const next=(cap.get(a.unit)??0n)+BigInt(rule.increment);
      if(next>BigInt(rule.maxCapacity))fail('capacity upgrade exceeds maximum');
      energyQuantity(String(next));if(BigInt(rule.costMinor)>BigInt(a.availableCashMinor))fail('insufficient capacity cash');
      cap.set(a.unit,next);usedUpgrades.add(a.upgradeId);fees.push({id:a.upgradeId,kind:'capacity',unit:a.unit,atSimS:simTimeS,costMinor:rule.costMinor});
      events.push({type:'increase-capacity',upgradeId:a.upgradeId,unit:a.unit,quantity:rule.increment});
    }else if(a.type==='hire-consultant'){
      const rule=policy?.consultants.find(r=>r.unit===a.unit)??fail('consultant policy unavailable');
      if(usedConsultants.has(a.consultantId))fail('duplicate consultant ID');
      if((consultants.get(a.unit)?.expiresAtSimS??-1)>simTimeS)fail('consultant already active');
      if(BigInt(rule.feeMinor)>BigInt(a.availableCashMinor))fail('insufficient consultant cash');
      const expiry=BigInt(simTimeS)+BigInt(rule.durationS);if(expiry>BigInt(MAX_INTEGER))fail('consultant expiry overflow');
      usedConsultants.add(a.consultantId);consultants.set(a.unit,{id:a.consultantId,unit:a.unit,issuedAtSimS:simTimeS,expiresAtSimS:Number(expiry),extraDiscountBps:rule.extraDiscountBps,feeMinor:rule.feeMinor});
      fees.push({id:a.consultantId,kind:'consultant',unit:a.unit,atSimS:simTimeS,costMinor:rule.feeMinor});
    }else if(a.type==='contract'||a.type==='prepay-electricity'){
      if(a.type==='prepay-electricity'&&!policy)fail('prepaid policy unavailable');
      const u=a.type==='prepay-electricity'?'Wh':a.unit;
      if(policy&&u==='Wh'&&a.type==='contract'&&!a.supplierId)fail('electricity requires prepaid stock contract');
      if(terms.has(a.contractId))fail('duplicate contract ID');
      if(a.expiresAtSimS<=simTimeS||a.expiresAtSimS-simTimeS>c.maxContractDurationS)fail('invalid contract expiry');
      const r=rules.get(u)??fail('market unit unavailable');
      const regional=a.type==='contract'&&a.supplierId?supplierUnit(c,a.supplierId,u):null;
      const readyAt=regional?seconds(simTimeS+regional.supplier.leadTimeS):undefined;
      if(readyAt!==undefined&&readyAt>=a.expiresAtSimS)fail('supplier logistics lead exceeds contract term');
      const base=prices.get(u)!;
      const p=regional?supplierPeriod(c,regional.supplier,regional.capacity.quantity,u,tick,base).price:base;
      const discount=regional?0:discountAt(r,simTimeS);
      const total=money(ceil(BigInt(a.quantity)*p*(10000n-BigInt(discount)),BigInt(r.priceQuantity)*10000n));
      const t:ContractTerms={id:a.contractId,unit:u,quantity:a.quantity,totalPriceMinor:total,issuedAtSimS:simTimeS,expiresAtSimS:a.expiresAtSimS,spotPriceMinor:money(p),spotPriceQuantity:r.priceQuantity,discountBps:discount,
        ...(regional?{supplierId:regional.supplier.supplierId,readyAtSimS:readyAt}:{})};
      terms.set(t.id,t);
      events.push({type:'register-contract',contract:{id:t.id,unit:t.unit,quantity:t.quantity,remainingQuantity:t.quantity,totalPriceMinor:t.totalPriceMinor}});
      if(a.type==='prepay-electricity'){
        debitDelivery(c,tick,delivered,'Wh',t.quantity);
        prepaidIds.add(t.id);
        events.push({type:'purchase',lotId:a.lotId,energy:{unit:'Wh',quantity:t.quantity},source:{kind:'contract',contractId:t.id,priceMinor:t.totalPriceMinor,priceQuantity:t.quantity},availableCashMinor:a.availableCashMinor});
      }
    }else if(a.type==='purchase'){
      const r=rules.get(a.unit)??fail('market unit unavailable');
      let source:unknown;
      const supplier=a.contractId===null?undefined:terms.get(a.contractId);
      if(policy&&a.unit==='Wh'&&!supplier?.supplierId)fail('electricity requires prepaid stock purchase');
      if(a.contractId===null)source={kind:'spot',contractId:null,priceMinor:money(prices.get(a.unit)!),priceQuantity:r.priceQuantity};
      else{
        const t=terms.get(a.contractId)??fail('unknown contract');
        if(prepaidIds.has(t.id))fail('prepaid contract already fully drawn');
        if(t.unit!==a.unit)fail('contract unit mismatch');
        if(!notExpired(simTimeS,t.expiresAtSimS))fail('contract expired');
        source={kind:'contract',contractId:t.id,priceMinor:t.totalPriceMinor,priceQuantity:t.quantity};
      }
      if(supplier?.supplierId){
        if(supplier.readyAtSimS===undefined||simTimeS<supplier.readyAtSimS)fail('regional shipment has not arrived');
        if(BigInt(a.quantity)>contractDelivery(c,supplier,tick,simTimeS,delivered)!)fail('regional supplier delivery quota exceeded');
        const key=supplierKey(supplier.supplierId,a.unit);
        delivered.set(key,(delivered.get(key)??0n)+BigInt(a.quantity));
      }else debitDelivery(c,tick,delivered,a.unit,a.quantity);
      events.push({type:'purchase',lotId:a.lotId,energy:{unit:a.unit,quantity:a.quantity},source,availableCashMinor:a.availableCashMinor});
    }else events.push(a);
  }
  const energy=decodeEnergyBook({schemaVersion:1,revision:events.length,capacity:s.capacity,contracts:[],events});
  const inventory=inspectEnergyBook(energy);
  const contracts=inventory.contracts.map(x=>{
    const t=terms.get(x.id)??fail('missing market contract');
    return {...t,...contractAvailability(x.remainingQuantity,t.expiresAtSimS,simTimeS,contractDelivery(c,t,tick,simTimeS,delivered))};
  });
  const next=tickAt(tick+1);
  const nextUpdateSimS=next>BigInt(MAX_INTEGER)||tick===10000?null:Number(next);
  const frozenBook=trustAndFreeze(s) as Book;
  const view=trustAndFreeze({revision:s.revision,simTimeS,tick,rngState:rng,nextUpdateSimS,secondsUntilUpdate:nextUpdateSimS===null?null:nextUpdateSimS-simTimeS,prices:c.rules.map(r=>({unit:r.unit,priceQuantity:r.priceQuantity,priceMinor:money(prices.get(r.unit)!)})),history,contracts,energy,inventory,...deliveryView(c,tick,delivered),...supplierView(c,tick,prices,delivered),procurement:policy?{policyId:policy.policyId,policyRevision:policy.revision,electricityMode:policy.electricityMode,prepaidContractIds:[...prepaidIds].sort(order),consultants:[...consultants.values()].sort((a,b)=>order(a.unit,b.unit)).map(x=>({...x,active:notExpired(simTimeS,x.expiresAtSimS)})),fees}:null}) as ReadonlyTree<MarketView>;
  const res:CachedMarketReplay={book:frozenBook,view,runtime:{rules,delivered,prices,history,terms,cap,consultants,usedConsultants,usedUpgrades,prepaidIds,fees,simTimeS,tick,rng}};
  trustedMarketReplays.set(frozenBook,res);
  return res;
}
function buildViewForNextAction(prev:CachedMarketReplay,nextActions:readonly Book['actions'][number][],energy:EnergyBook,rt?:Partial<MarketRuntimeState>):EnergyMarketBook{
  const s=prev.book,c=s.config,r0=prev.runtime;
  const simTimeS=rt?.simTimeS??r0.simTimeS;
  const tick=rt?.tick??r0.tick;
  const rng=rt?.rng??r0.rng;
  const prices=rt?.prices??r0.prices;
  const history=rt?.history??r0.history;
  const delivered=rt?.delivered??r0.delivered;
  const consultants=rt?.consultants??r0.consultants;
  const fees=rt?.fees??r0.fees;
  const nextRuntime:MarketRuntimeState={...r0,simTimeS,tick,rng,prices,history,delivered,consultants,fees};
  const inventory=inspectEnergyBook(energy);
  const contracts=inventory.contracts.map(x=>{
    const t=nextRuntime.terms.get(x.id)??fail('missing market contract');
    return {...t,...contractAvailability(x.remainingQuantity,t.expiresAtSimS,simTimeS,contractDelivery(c,t,tick,simTimeS,delivered))};
  });
  const nextTickAt=BigInt(c.startSimS)+BigInt(c.periodS)*BigInt(tick+1);
  const nextUpdateSimS=nextTickAt>BigInt(MAX_INTEGER)||tick===10000?null:Number(nextTickAt);
  const nextBook=trustAndFreeze({schemaVersion:1 as const,revision:s.revision+1,config:s.config,capacity:s.capacity,actions:nextActions}) as Book;
  const nextPrices=rt?.prices?c.rules.map(r=>({unit:r.unit,priceQuantity:r.priceQuantity,priceMinor:money(prices.get(r.unit)!)})):prev.view.prices;
  const policy=c.procurementPolicy;
  const view=trustAndFreeze({
    revision:nextBook.revision,simTimeS,tick,rngState:rng,nextUpdateSimS,secondsUntilUpdate:nextUpdateSimS===null?null:nextUpdateSimS-simTimeS,
    prices:nextPrices,history,contracts,energy,inventory,...deliveryView(c,tick,delivered),...supplierView(c,tick,prices,delivered),
    procurement:policy?{policyId:policy.policyId,policyRevision:policy.revision,electricityMode:policy.electricityMode,prepaidContractIds:prev.view.procurement!.prepaidContractIds,consultants:rt?.consultants||rt?.simTimeS!==undefined?[...consultants.values()].sort((a,b)=>order(a.unit,b.unit)).map(x=>({...x,active:notExpired(simTimeS,x.expiresAtSimS)})):prev.view.procurement!.consultants,fees}:null,
  }) as ReadonlyTree<MarketView>;
  trustedMarketReplays.set(nextBook,{book:nextBook,view,runtime:nextRuntime});
  return nextBook as EnergyMarketBook;
}
/** Market book is the authoritative history of timed procurement actions; R23
 * inventory is a derived immutable projection. Contract activation is a locked
 * purchase commitment, not prepaid stock; actual draws pay the R23 lot cost.
 * Cash/obligation settlement and trusted simulation time are R29/R34/R39. */
export function createEnergyMarket(config:unknown,capacity:unknown):EnergyMarketBook{
  return decodeEnergyMarket({schemaVersion:1,revision:0,config,capacity,actions:[]});
}
export function decodeEnergyMarket(input:unknown):EnergyMarketBook{return replay(input).book as EnergyMarketBook;}
export function inspectEnergyMarket(input:unknown){return replay(input).view;}
/** Finance read-side on the authoritative simulation clock. Expiry is an
 * exclusive timestamp, not a simulated price tick or a journal event. Keep
 * the persisted market timestamp, prices, inventory, and action history intact. */
export function inspectEnergyMarketAvailabilityAt(input:unknown,atInput:unknown){
  const meta=replay(input),view=meta.view,atSimS=seconds(atInput);
  if(atSimS<view.simTimeS)fail('availability cannot precede recorded market state');
  return freeze({
    ...view,availabilityAsOfSimS:atSimS,
    secondsUntilUpdate:view.nextUpdateSimS===null?null:Math.max(0,view.nextUpdateSimS-atSimS),
    contracts:view.contracts.map(c=>{
      return {...c,...contractAvailability(c.remainingQuantity,c.expiresAtSimS,atSimS,contractDelivery(meta.book.config,c,view.tick,atSimS,meta.runtime.delivered))};
    }),
    procurement:view.procurement===null?null:{
      ...view.procurement,consultants:view.procurement.consultants.map(x=>({...x,active:notExpired(atSimS,x.expiresAtSimS)})),
    },
  });
}

function canonicalSingleAction(a:Decoded<typeof command>['action']){
  if(a.type==='reserve')return {...a,requirements:[...a.requirements].sort((x,y)=>order(x.unit,y.unit))};
  if(a.type==='close')return {...a,actual:[...a.actual].sort((x,y)=>order(x.unit,y.unit))};
  return a;
}
function appendMarketAction(input:unknown,q:Decoded<typeof command>):EnergyMarketBook{
  const prev=replay(input),s=prev.book,c=s.config,r0=prev.runtime;
  if(s.revision!==q.expectedRevision)fail('STALE_MARKET_REVISION');
  const cleanAct=trustAndFreeze(canonicalSingleAction(q.action)) as Book['actions'][number];
  const nextActions=[...s.actions,cleanAct];
  if(cleanAct.type==='advance'){
    if(cleanAct.targetSimS<=r0.simTimeS)fail('simulation time must strictly advance');
    const targetTicks=(BigInt(cleanAct.targetSimS)-BigInt(c.startSimS))/BigInt(c.periodS);
    if(targetTicks===BigInt(r0.tick))return buildViewForNextAction(prev,nextActions,prev.view.energy,{simTimeS:cleanAct.targetSimS});
    const prices=new Map(r0.prices);
    const history=r0.history.map(h=>({unit:h.unit,priceQuantity:h.priceQuantity,points:[...h.points]}));
    const {tick,rng}=runMarketTicks(c,cleanAct.targetSimS,r0.tick,r0.rng,prices,history);
    return buildViewForNextAction(prev,nextActions,prev.view.energy,{simTimeS:cleanAct.targetSimS,tick,rng,prices,history,delivered:new Map()});
  }
  if(cleanAct.type==='reserve'||cleanAct.type==='close'){
    const energy=applyEnergyEvent(prev.view.energy,{expectedRevision:prev.view.energy.revision,event:cleanAct});
    return buildViewForNextAction(prev,nextActions,energy);
  }
  if(cleanAct.type==='purchase'){
    if(cleanAct.contractId&&r0.terms.get(cleanAct.contractId)?.supplierId)return decodeEnergyMarket({...s,actions:nextActions,revision:s.revision+1});
    const policy=c.procurementPolicy;
    const r=r0.rules.get(cleanAct.unit)??fail('market unit unavailable');
    let source:unknown;
    if(policy&&cleanAct.unit==='Wh')fail('electricity requires prepaid stock purchase');
    if(cleanAct.contractId===null)source={kind:'spot',contractId:null,priceMinor:money(r0.prices.get(cleanAct.unit)!),priceQuantity:r.priceQuantity};
    else{
      const t=r0.terms.get(cleanAct.contractId)??fail('unknown contract');
      if(r0.prepaidIds.has(t.id))fail('prepaid contract already fully drawn');
      if(t.unit!==cleanAct.unit)fail('contract unit mismatch');
      if(!notExpired(r0.simTimeS,t.expiresAtSimS))fail('contract expired');
      source={kind:'contract',contractId:t.id,priceMinor:t.totalPriceMinor,priceQuantity:t.quantity};
    }
    const delivered=new Map(r0.delivered);
    debitDelivery(c,r0.tick,delivered,cleanAct.unit,cleanAct.quantity);
    const energy=applyEnergyEvent(prev.view.energy,{expectedRevision:prev.view.energy.revision,event:{type:'purchase',lotId:cleanAct.lotId,energy:{unit:cleanAct.unit,quantity:cleanAct.quantity},source,availableCashMinor:cleanAct.availableCashMinor}});
    return buildViewForNextAction(prev,nextActions,energy,{delivered});
  }
  return decodeEnergyMarket({...s,actions:nextActions,revision:s.revision+1});
}
export function applyMarketAction(input:unknown,cmd:unknown):EnergyMarketBook{
  const q=command(cmd);
  if((q.action.type==='reserve'||q.action.type==='close')&&q.action.planSha256!==undefined)fail('bound market action requires TripEnergyPlan');
  if(q.action.type==='prepay-electricity'||q.action.type==='upgrade-capacity'||q.action.type==='hire-consultant')fail('procurement requires trusted cash candidate');
  return appendMarketAction(input,q);
}
const boundCommand=object({expectedRevision:integer,planSha256:sha256});
/** Derive the bound event through C14, append it to the authoritative R24
 * history and require the resulting R23 projection to equal the C14 candidate.
 * Neither API writes stock/cash outside the single market book. */
export function reserveMarketTrip(input:unknown,plan:TripEnergyPlan,cmd:unknown):EnergyMarketBook{
 const q=boundCommand(cmd),prev=replay(input),s=prev.book;
 if(s.revision!==q.expectedRevision)fail('STALE_MARKET_REVISION');
 if(!(plan instanceof TripEnergyPlan))fail('validated TripEnergyPlan required');
 const energy=prev.view.energy,next=plan.reserve(energy,{expectedRevision:energy.revision,planSha256:q.planSha256});
 const act=command({expectedRevision:s.revision,action:next.events[next.events.length-1]}).action;
 const cleanAct=trustAndFreeze(canonicalSingleAction(act)) as Book['actions'][number];
 return buildViewForNextAction(prev,[...s.actions,cleanAct],next);
}
export async function settleMarketTrip(input:unknown,plan:TripEnergyPlan,cmd:unknown,evidence:unknown):Promise<EnergyMarketBook>{
 const q=boundCommand(cmd),prev=replay(input),s=prev.book;
 if(s.revision!==q.expectedRevision)fail('STALE_MARKET_REVISION');
 if(!(plan instanceof TripEnergyPlan))fail('validated TripEnergyPlan required');
 const energy=prev.view.energy,next=await plan.settle(energy,{expectedRevision:energy.revision,planSha256:q.planSha256},evidence);
 const act=command({expectedRevision:s.revision,action:next.events[next.events.length-1]}).action;
 const cleanAct=trustAndFreeze(canonicalSingleAction(act)) as Book['actions'][number];
 return buildViewForNextAction(prev,[...s.actions,cleanAct],next);
}
const purchaseIntent=object({type:enumeration(['purchase']),lotId:id,unit,quantity:positive,contractId:nullable(id)});
const prepayIntent=object({type:enumeration(['prepay-electricity']),contractId:id,lotId:id,quantity:positive,expiresAtSimS:seconds});
const upgradeIntent=object({type:enumeration(['upgrade-capacity']),upgradeId:id,unit});
const consultantIntent=object({type:enumeration(['hire-consultant']),consultantId:id,unit});
function intent(v:unknown,p='intent'){
 const r=record(v,p);
 if(r.type==='purchase')return purchaseIntent(v,p);
 if(r.type==='prepay-electricity')return prepayIntent(v,p);
 if(r.type==='upgrade-capacity')return upgradeIntent(v,p);
 if(r.type==='hire-consultant')return consultantIntent(v,p);
 return fail('unknown procurement intent');
}
const procurementCommand=object({expectedRevision:integer,expectedMarketSha256:sha256,intents:list(intent,1,128)});
const cashContext=object({availableCashMinor:minor,ledgerRevision:integer});
export const marketSnapshotHash=(input:unknown)=>digest(decodeEnergyMarket(input));
/** Bounded all-or-nothing procurement candidate. One trusted opening cash budget,
 * sequential deductions, locked market basis and ledger revision. Caller must
 * atomically commit market/energy AND matching accounting postings; do not treat
 * this returned cash projection as an authoritative wallet. */
export async function prepareMarketProcurement(input:unknown,trustedCash:unknown,cmd:unknown){
 const s=decodeEnergyMarket(input),q=procurementCommand(cmd),cash=cashContext(trustedCash);
 if(s.revision!==q.expectedRevision||await digest(s)!==q.expectedMarketSha256)fail('STALE_MARKET_BASIS');
 let current=s,remaining=BigInt(cash.availableCashMinor);
 const receipts:{id:string;kind:string;costMinor:string}[]=[];
 for(const i of q.intents){
  const next=appendMarketAction(current,command({expectedRevision:current.revision,action:{...i,availableCashMinor:money(remaining)}}));
  const v=inspectEnergyMarket(next);
  let cost:string,id:string;
  if(i.type==='purchase'||i.type==='prepay-electricity'){
   id=i.lotId;cost=v.inventory.lots.find(x=>x.lot.id===id)?.originalCostMinor??fail('missing procurement lot');
  }else{
   id=i.type==='upgrade-capacity'?i.upgradeId:i.consultantId;
   const kind=i.type==='upgrade-capacity'?'capacity':'consultant';
   cost=v.procurement?.fees.find(x=>x.id===id&&x.kind===kind)?.costMinor??fail('missing procurement fee');
  }
  if(BigInt(cost)>remaining)fail('insufficient cumulative procurement cash');
  remaining-=BigInt(cost);receipts.push({id,kind:i.type,costMinor:cost});current=next;
 }
 const result={schemaVersion:1 as const,openingMarketSha256:q.expectedMarketSha256,expectedLedgerRevision:cash.ledgerRevision,openingCashMinor:cash.availableCashMinor,spentMinor:money(BigInt(cash.availableCashMinor)-remaining),remainingCashMinor:money(remaining),receipts,market:current,energy:inspectEnergyMarket(current).energy};
 return freeze({...result,sha256:await digest(result)});
}

