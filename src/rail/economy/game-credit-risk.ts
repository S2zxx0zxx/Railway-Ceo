/** Fictional game stress indicator; it is not a lending model or real rating. */
export const GAME_CREDIT_RISK=Object.freeze({
 id:'game-credit-risk-v1',windowS:7*86400,minCompletedTrips:3,
 revenueStressBps:7500n,costStressBps:11500n,
 weightCoverage:4500n,weightLeverage:3000n,weightStress:2500n,
});
const BP=10000n;
const min=(a:bigint,b:bigint)=>a<b?a:b;
const max=(a:bigint,b:bigint)=>a>b?a:b;

export function assessGameCreditRisk(i:{observedS:number;completedTrips:number;availableCashMinor:string;
 assetMinor:string;payoffMinor:string;otherLiabilitiesMinor:string;payrollArrearsMinor:string;
 nearDebtServiceMinor:string;currentDebtServiceMinor:string;revenueMinor:string;operatingCostsMinor:string}){
 const p=GAME_CREDIT_RISK,c=BigInt(i.availableCashMinor),asset=BigInt(i.assetMinor);
 const debt=BigInt(i.payoffMinor)+BigInt(i.otherLiabilitiesMinor),payroll=BigInt(i.payrollArrearsMinor),due=BigInt(i.currentDebtServiceMinor);
 const revenue=max(0n,BigInt(i.revenueMinor)),cost=max(0n,BigInt(i.operatingCostsMinor));
 const projectedDue=BigInt(i.nearDebtServiceMinor);
 const troubled=due>0n||payroll>0n;
 const coverageNeed=projectedDue+cost+payroll;
 const coverage=coverageNeed>0n?min(BP,c*BP/coverageNeed):BP;
 const leverage=asset>0n?min(BP,debt*BP/asset):debt>0n?BP:0n;
 const stressedSurplus=revenue*p.revenueStressBps/BP-(cost*p.costStressBps+BP-1n)/BP-projectedDue;
 const stressScore=stressedSurplus>=0n?BP:coverageNeed>0n?max(0n,BP+stressedSurplus*BP/coverageNeed):0n;
 const sufficient=i.observedS>=p.windowS&&i.completedTrips>=p.minCompletedTrips;
 const score=sufficient?Number((coverage*p.weightCoverage+(BP-leverage)*p.weightLeverage+stressScore*p.weightStress)/BP):null;
 const grade=troubled?'ARREARS':score===null?'UNRATED':score>=8500?'STRONG':score>=6500?'STABLE':score>=4000?'WATCH':'HIGH RISK';
 return Object.freeze({policyId:p.id,grade,scoreBps:score,coverageBps:Number(coverage),leverageBps:Number(leverage),
  stressedSurplusMinor:String(stressedSurplus),projectedDueMinor:String(projectedDue),completedTrips:i.completedTrips,
  observedS:i.observedS,minimumTrips:p.minCompletedTrips,windowS:p.windowS});
}
