import { energyQuantity, integer } from '../../domain/units';
import type { continuousMovementWork } from './continuous-work';
import { rampClippedIntegral } from './ramp-polynomial';

type Work = ReturnType<typeof continuousMovementWork>[number];
type Part = Work['parts'][number];
type Sink = Readonly<{ gridPowerW: number; storagePowerW: number }>;

const SCALE = 1_000_000;
function safe(v: number, label: string) {
  if (!Number.isFinite(v) || v < 0 || v > Number.MAX_SAFE_INTEGER) throw new RangeError('RC16: invalid ' + label);
  return v;
}
const microJ = (v: number, round: 'ceil'|'floor') => {
  const joules=Math.floor(safe(v,'energy in joules'));
  return BigInt(joules)*BigInt(SCALE)+BigInt(Math[round]((v-joules)*SCALE));
};
const ceilJ=(v:number)=>microJ(v,'ceil');
const floorJ=(v:number)=>microJ(v,'floor');
const min = (a: bigint,b: bigint)=>a<b?a:b;

/** Integrate min(cap, max(0, η_regen * -vF(v))) over a linear speed ramp.
 * The degree-three power law is monotone between derivative roots. Split there
 * and at each threshold crossing, then integrate each polynomial exactly.
 */
function clipping(part: Part, efficiency: number) {
  if(part.powerPolynomialW){
    const power=part.powerPolynomialW.map(w=>-efficiency*w);
    return (cap:number,until=1)=>safe(rampClippedIntegral(power,cap,until)*part.durationS,'recovery integral');
  }
  const { baseN:a, linearNPerMps:b, quadraticNPerMpsSquared:c }=part.tractionForce;
  const v0=part.entryMps, speedDelta=part.exitMps-v0;
  const speed=(x:number)=>v0+x*speedDelta;
  const power=(x:number)=>{
    const v=speed(x);
    return -efficiency*v*(a+v*(b+c*v));
  };
  const pieces=[0,1];
  if(speedDelta!==0){
    const add=(v:number)=>{const x=(v-v0)/speedDelta;if(x>0&&x<1)pieces.push(x);};
    if(c!==0){
      const disc=4*b*b-12*c*a;
      if(disc>=0){
        const root=Math.sqrt(disc);
        const q=-(2*b+(b<0?-root:root))/2;
        if(q!==0){add(q/(3*c));add(a/q);}
        else add(0);
      }
    }else if(b!==0)add(-a/(2*b));
    pieces.sort((x,y)=>x-y);
  }
  const mean=(lo:number,hi:number)=>{
    const x=speed(lo),y=speed(hi);
    return -efficiency*(a*(x+y)/2+b*(x*x+x*y+y*y)/3+c*(x+y)*(x*x+y*y)/4);
  };
  const cross=(lo:number,hi:number,target:number)=>{
    const below=power(lo)<target;
    for(let i=0;i<53;i++){
      const mid=(lo+hi)/2;
      if((power(mid)<target)===below)lo=mid;else hi=mid;
    }
    return (lo+hi)/2;
  };
  return (cap:number,until=1)=>{
    if(cap<=0||until<=0)return 0;
    let value=0;
    for(let i=1;i<pieces.length&&pieces[i-1]<until;i++){
      const lo=pieces[i-1],hi=Math.min(until,pieces[i]);
      const nodes=[lo,hi],p=power(lo),q=power(hi);
      for(const target of [0,cap]){
        if(Math.min(p,q)<target&&target<Math.max(p,q))nodes.push(cross(lo,hi,target));
      }
      nodes.sort((a,b)=>a-b);
      for(let j=1;j<nodes.length;j++){
        const l=nodes[j-1],r=nodes[j],m=power((l+r)/2);
        value+=(r-l)*(m<=0?0:m>=cap?cap:Math.max(0,Math.min(cap,mean(l,r))));
      }
    }
    return safe(value*part.durationS,'recovery integral');
  };
}

/**
 * Line-electric evidence from the exact motion envelope used for position and
 * arrival. The caller must supply one authoritative receptive allocation per
 * route edge; an absent allocation is not inferred from electrification.
 * Treat grid export as an informational sink, never an offset to grid import.
 * Storage starts with explicit headroom and is not discharged by this model.
 */
export function continuousElectricEnergy(wheels:readonly Work[], input:Readonly<{
  tractionEfficiencyBps:number; regenerationEfficiencyBps:number;
  maximumRegenerativeElectricalPowerW:number; movingAuxiliaryPowerW:number; stationaryAuxiliaryPowerW:number;
  stationaryDurationUs:number;
  storageHeadroomJ:number; sinkPriority:'grid-first'|'storage-first'; edgeAllocations:readonly Sink[];
}>) {
  if(wheels.length<1||wheels.length>100_000||wheels.length!==input.edgeAllocations.length)throw new RangeError('RC16: one allocation required per movement edge');
  const tractionEfficiency=BigInt(integer(input.tractionEfficiencyBps,'traction efficiency',1,10_000));
  const recoveryEfficiency=integer(input.regenerationEfficiencyBps,'regeneration efficiency',0,10_000)/10_000;
  const generator=integer(input.maximumRegenerativeElectricalPowerW,'generator power');
  const movingAux=integer(input.movingAuxiliaryPowerW,'moving auxiliary power');
  const stoppedAux=BigInt(integer(input.stationaryAuxiliaryPowerW,'stationary auxiliary power'));
  const stoppedUs=BigInt(integer(input.stationaryDurationUs,'stationary duration'));
  let headroom=BigInt(integer(input.storageHeadroomJ,'storage headroom'))*BigInt(SCALE);
  if(input.sinkPriority!=='grid-first'&&input.sinkPriority!=='storage-first')throw new RangeError('RC16: invalid sink priority');
  const gridFirst=input.sinkPriority==='grid-first';
  let traction=0n, moving=0n, braking=0n, potential=0n, store=0n, grid=0n;
  const rows=[];
  for(let i=0;i<wheels.length;i++){
    const wheel=wheels[i],sink=input.edgeAllocations[i];
    const gridP=integer(sink.gridPowerW,'allocated grid power'),storeP=integer(sink.storagePowerW,'allocated storage power');
    const wheelWork=ceilJ(wheel.tractionJ),wheelBraking=floorJ(wheel.brakingJ),aux=ceilJ(wheel.profile.durationS*movingAux);
    const gridBefore=grid,storeBefore=store,potentialBefore=potential;
    traction+=wheelWork;
    braking+=wheelBraking;
    moving+=aux;
    for(const part of wheel.parts){
      if(part.brakingJ===0)continue;
      const integral=clipping(part,recoveryEfficiency);
      const max=min(floorJ(integral(generator)),floorJ(part.brakingJ*recoveryEfficiency));
      potential+=max;
      if(max===0n)continue;
      const primary=gridFirst?gridP:storeP;
      const joint=Math.min(generator,gridP+storeP);
      const toGrid=(x:number)=>gridFirst?integral(Math.min(generator,gridP),x):Math.max(0,integral(joint,x)-integral(Math.min(generator,storeP),x));
      const toStore=(x:number)=>gridFirst?Math.max(0,integral(joint,x)-toGrid(x)):integral(Math.min(generator,primary),x);
      const fullStore=toStore(1);
      let gridRaw=toGrid(1),stored=min(max,min(headroom,floorJ(fullStore)));
      if(!gridFirst&&stored<floorJ(fullStore)){
        // Once storage saturates, the grid becomes first and only sink.
        // Invert the cumulative storage integral on this same motion interval.
        const available=Number(stored/BigInt(SCALE))+Number(stored%BigInt(SCALE))/SCALE;
        let lo=0,hi=1;
        for(let n=0;n<53;n++){
          const mid=(lo+hi)/2;
          if(toStore(mid)<=available)lo=mid;else hi=mid;
        }
        const onlyGrid=Math.min(generator,gridP);
        gridRaw=toGrid(lo)+Math.max(0,integral(onlyGrid)-integral(onlyGrid,hi));
      }
      const exported=min(max-stored,floorJ(gridRaw));
      store+=stored;grid+=exported;headroom-=stored;
    }
    rows.push(Object.freeze({
      grossImportNumerator:String(wheelWork*10_000n+aux*tractionEfficiency),
      brakingWheelMicroJ:String(wheelBraking),potentialRecoveryMicroJ:String(potential-potentialBefore),
      gridExportMicroJ:String(grid-gridBefore),storageAcceptedMicroJ:String(store-storeBefore),
    }));
  }
  const auxiliary=moving+stoppedAux*stoppedUs;
  const total=traction*10_000n+auxiliary*tractionEfficiency;
  const whDen=tractionEfficiency*BigInt(3600*SCALE);
  return Object.freeze({
    rows:Object.freeze(rows),unit:'Wh' as const, quantity:energyQuantity(String((total+whDen-1n)/whDen)),
    tractionWheelMicroJ:String(traction), auxiliaryMicroJ:String(auxiliary), brakingWheelMicroJ:String(braking),
    potentialRecoveryMicroJ:String(potential), gridExportMicroJ:String(grid),
    storageAcceptedMicroJ:String(store), rejectedPotentialMicroJ:String(potential-grid-store),
    remainingStorageHeadroomMicroJ:String(headroom),
    grossImportMicroJ:Object.freeze({numerator:String(total),denominator:String(tractionEfficiency)}),
  });
}
