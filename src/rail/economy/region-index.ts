import {minor,seconds} from '../../domain/units';
export const PRIVATE_CAPEX_INDEX='private-regional-capex-v1' as const;
const periodS=30*86400;
const regional=Object.freeze({
 's-csmt':{rate:55,phase:0},'s-ndls':{rate:47,phase:2},
 's-hwh':{rate:36,phase:4},'s-sbc':{rate:51,phase:6},
});
const cycle=[0,25,45,65,35,5,-25,-45,-25,0,15,0] as const;
/** Exogenous, bounded game index. Not CPI, supplier evidence or macro forecasting. */
export function regionalCapitalIndex(stationId:string,atSimS:number){
 const at=seconds(atSimS),region=regional[stationId as keyof typeof regional];
 const tick=Math.floor(at/periodS);
 if(!region||tick===0)return {indexBps:10000,tick,effectiveSimS:tick*periodS};
 const seasonal=cycle[(tick+region.phase)%cycle.length]-cycle[region.phase];
 const indexBps=10000+Math.max(-500,Math.min(2000,Math.min(tick,100)*region.rate+seasonal));
 return {indexBps,tick,effectiveSimS:tick*periodS};
}
export function indexedCapexMinor(baseMinor:string,indexBps:number){
 if(!Number.isSafeInteger(indexBps)||indexBps<9500||indexBps>12000)throw Error('Capital index outside private policy bounds');
 return minor(String((BigInt(minor(baseMinor))*BigInt(indexBps)+9999n)/10000n));
}
