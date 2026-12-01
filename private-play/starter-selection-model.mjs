// UI-04 reference targets for fictional starter models; not yet authoritative simulation inputs.
// Keep the legacy catalogue unchanged until a versioned save-compatible balance migration.
export const STARTER_ORDER = Object.freeze(['rc-dp-01','rc-ep-01']);
export const STARTER_TARGETS = Object.freeze({
  'rc-dp-01': Object.freeze({maxSpeedKmh:75,power:500,powerUnit:'bhp',rangeKm:350,consumption:7.50,consumptionUnit:'liter/km',capacity:450,constructed:1966,pantograph:'None'}),
  'rc-ep-01': Object.freeze({maxSpeedKmh:160,power:2500,powerUnit:'kW',rangeKm:660,consumption:49.50,consumptionUnit:'kWh/km',capacity:350,constructed:2008,pantograph:'Single arm'}),
});
export function nextStarter(index,direction){
  if(!Number.isInteger(index)||index<0||index>=STARTER_ORDER.length||![-1,1].includes(direction))throw Error('Invalid starter navigation');
  return Math.max(0,Math.min(STARTER_ORDER.length-1,index+direction));
}
export function isStarter(id){return STARTER_ORDER.includes(id);}
