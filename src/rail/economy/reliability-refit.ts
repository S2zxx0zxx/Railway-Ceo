/** Private game preset. A wear-reducing maintenance material, not a real
 * locomotive modification or a change to route/voltage/axle eligibility. */
export const PRIVATE_WEAR_LINER=Object.freeze({
 id:'wear-liner-v1',
 classification:'CALIBRATED_GAME',
 expenseMinor:'1500000',
 wearReductionBps:800,
 minimumConditionBps:7000,
 compatibleModelIds:Object.freeze(['rc-dp-01','rc-dp-02','rc-dp-03','rc-ep-01','rc-ep-02','rc-ep-03','rc-fl-01','rc-fl-02']),
} as const);
export function canFitWearLiner(modelId:string){
 return PRIVATE_WEAR_LINER.compatibleModelIds.some(id=>id===modelId);
}
