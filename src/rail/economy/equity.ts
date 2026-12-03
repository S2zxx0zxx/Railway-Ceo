// R30 C21: bounded fictional local share ownership and NPC budgets only.
// No real securities, deposits, cash-out, or second company cash wallet.
import {decodeShareLedger} from '../../domain/models';
import {integer,minor,signedMinor,seconds,basisPoints,checkedAdd} from '../../domain/units';
import {object,list,distinct,id,enumeration,refine,record,version1,sha256,type Decoded} from '../../domain/validation';
import type {ReadonlyTree} from '../graph';
const fail=(s:string):never=>{throw new TypeError('Fictional equity: '+s);};
const money=(n:bigint)=>minor(String(n)),order=(a:string,b:string)=>a<b?-1:a>b?1:0;
const positive=refine(integer,n=>n>0,'positive shares required'),positiveMoney=refine(minor,n=>n!=='0','positive price required');
function freeze<T>(v:T):ReadonlyTree<T>{if(v!==null&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v);}return v as ReadonlyTree<T>;}
// New-command gate only. Do not include this optional approval in the v1
// equity book: old authenticated issues must still replay unchanged.
const ipoEligibilityShape={policyId:id,minCompanyAgeSimS:refine(seconds,n=>n>0,'positive IPO maturity required'),minCompletedTrips:refine(integer,n=>n>0,'positive IPO completed-trip requirement'),maxUnpaidPayrollMinor:minor};
const ipoEligibilityPolicy=object({policyId:ipoEligibilityShape.policyId,approval:enumeration(['APPROVED']),minCompanyAgeSimS:ipoEligibilityShape.minCompanyAgeSimS,minCompletedTrips:ipoEligibilityShape.minCompletedTrips,maxUnpaidPayrollMinor:ipoEligibilityShape.maxUnpaidPayrollMinor});
export const PRIVATE_GAME_IPO=Object.freeze({policyId:'private-game-ipo-v1',classification:'CALIBRATED_GAME',minCompanyAgeSimS:7*86400,minCompletedTrips:3,maxUnpaidPayrollMinor:'0'} as const);
const calibratedIpo=object({policyId:enumeration([PRIVATE_GAME_IPO.policyId]),classification:enumeration([PRIVATE_GAME_IPO.classification]),minCompanyAgeSimS:ipoEligibilityShape.minCompanyAgeSimS,minCompletedTrips:ipoEligibilityShape.minCompletedTrips,maxUnpaidPayrollMinor:minor});
export function decodeIpoEligibilityPolicy(input:unknown){
 if(!Object.hasOwn(record(input,'IPO eligibility policy'),'classification'))return freeze(ipoEligibilityPolicy(input));
 const p=calibratedIpo(input);
 if(p.minCompanyAgeSimS!==PRIVATE_GAME_IPO.minCompanyAgeSimS||p.minCompletedTrips!==PRIVATE_GAME_IPO.minCompletedTrips||p.maxUnpaidPayrollMinor!==PRIVATE_GAME_IPO.maxUnpaidPayrollMinor)fail('invalid private game IPO calibration');
 return freeze(p);
}
export type IpoEligibilityFacts={
 simTimeS:number|null;companyOpenedSimS:number|null;completedTrips:number|null;
 governanceStage:string|null;equityConfigured:boolean;stockConfigured:boolean;
 payoffEquityMinor:string|null;availableCashMinor:string|null;
 minPayoffEquityMinor:string|null;minAvailableCashMinor:string|null;
 maturedUnpaidLoans:number|null;overdueInstallments:number|null;unpaidPayrollMinor:string|null;recentOperatingMarginMinor?:string|null;
};
const eligibilityReasons={
 IPO_POLICY_UNCONFIGURED:'IPO approval policy is not configured for this save.',
 IPO_POLICY_NOT_APPROVED:'The IPO approval policy is missing valid, approved terms.',
 IPO_MARKET_UNAVAILABLE:'Both fictional equity and stock policies must be configured.',
 IPO_COMPANY_NOT_HEALTHY:'The company must be healthy before issuing IPO shares.',
 IPO_FACTS_UNAVAILABLE:'Verified company age, operations, debt, payroll, and liquidity are required.',
 IPO_COMPANY_IMMATURE:'The company has not reached the approved minimum operating age.',
 IPO_INSUFFICIENT_COMPLETED_TRIPS:'The company has not completed the approved minimum number of trips.',
 IPO_MATURED_UNPAID_DEBT:'Matured unpaid debt must be resolved before issuing IPO shares.',
 IPO_OVERDUE_INSTALLMENTS:'Overdue installments must be resolved before issuing IPO shares.',
 IPO_UNPAID_PAYROLL:'Unpaid payroll exceeds the approved IPO allowance.',
 IPO_OPERATING_LOSS:'A positive recent operating margin from saved trips is required.',
 IPO_BELOW_EQUITY_FLOOR:'Payoff-adjusted equity is below the configured issuance minimum.',
 IPO_BELOW_CASH_FLOOR:'Available cash is below the configured issuance minimum.',
} as const;
type IpoEligibilityFailure=keyof typeof eligibilityReasons;
export type IpoEligibilityDecision={eligible:true;code:'IPO_ELIGIBLE';reason:null}|{eligible:false;code:IpoEligibilityFailure;reason:string};
const ipoBlocked=(code:IpoEligibilityFailure):IpoEligibilityDecision=>({eligible:false,code,reason:eligibilityReasons[code]});
const validatedIpoFacts=object({simTimeS:seconds,companyOpenedSimS:seconds,completedTrips:integer,payoffEquityMinor:signedMinor,availableCashMinor:minor,minPayoffEquityMinor:minor,minAvailableCashMinor:minor,maturedUnpaidLoans:integer,overdueInstallments:integer,unpaidPayrollMinor:minor});
/** Pure, fail-closed approval for new fictional IPO issuance. Caller supplies a
 * single committed finance snapshot; no preview/UX flag may stand in for it. */
export function evaluateIpoEligibility(policyInput:unknown,facts:IpoEligibilityFacts):IpoEligibilityDecision{
 if(policyInput===undefined||policyInput===null)return ipoBlocked('IPO_POLICY_UNCONFIGURED');
 let approved:ReturnType<typeof decodeIpoEligibilityPolicy>;
 try{approved=decodeIpoEligibilityPolicy(policyInput);}catch{return ipoBlocked('IPO_POLICY_NOT_APPROVED');}
 if(facts.equityConfigured!==true||facts.stockConfigured!==true)return ipoBlocked('IPO_MARKET_UNAVAILABLE');
 if(facts.governanceStage===null)return ipoBlocked('IPO_FACTS_UNAVAILABLE');
 if(facts.governanceStage!=='HEALTHY')return ipoBlocked('IPO_COMPANY_NOT_HEALTHY');
 const {equityConfigured:_equity,stockConfigured:_stock,governanceStage:_stage,recentOperatingMarginMinor,...raw}=facts;
 let f:Decoded<typeof validatedIpoFacts>;
 try{f=validatedIpoFacts(raw);}catch{return ipoBlocked('IPO_FACTS_UNAVAILABLE');}
 if(f.companyOpenedSimS>f.simTimeS)return ipoBlocked('IPO_FACTS_UNAVAILABLE');
 if(f.simTimeS-f.companyOpenedSimS<approved.minCompanyAgeSimS)return ipoBlocked('IPO_COMPANY_IMMATURE');
 if(f.completedTrips<approved.minCompletedTrips)return ipoBlocked('IPO_INSUFFICIENT_COMPLETED_TRIPS');
 if(f.maturedUnpaidLoans)return ipoBlocked('IPO_MATURED_UNPAID_DEBT');
 if(f.overdueInstallments)return ipoBlocked('IPO_OVERDUE_INSTALLMENTS');
 if(BigInt(f.unpaidPayrollMinor)>BigInt(approved.maxUnpaidPayrollMinor))return ipoBlocked('IPO_UNPAID_PAYROLL');
 if(BigInt(f.payoffEquityMinor)<BigInt(f.minPayoffEquityMinor))return ipoBlocked('IPO_BELOW_EQUITY_FLOOR');
 if(BigInt(f.availableCashMinor)<BigInt(f.minAvailableCashMinor))return ipoBlocked('IPO_BELOW_CASH_FLOOR');
 if('classification' in approved){
   let margin:string;
   try{margin=signedMinor(recentOperatingMarginMinor);}catch{return ipoBlocked('IPO_FACTS_UNAVAILABLE');}
   if(BigInt(margin)<=0n)return ipoBlocked('IPO_OPERATING_LOSS');
 }
 return {eligible:true,code:'IPO_ELIGIBLE',reason:null};
}
const policy=refine(object({policyId:id,companyId:id,startSimS:seconds,founderId:id,founderShares:positive,maxIssued:positive,minFounderBps:basisPoints,maxIssueDilutionBps:basisPoints,minPayoffEquityMinor:minor,minAvailableCashMinor:minor,subscriptionPriceMinor:positiveMoney,minTradePriceMinor:positiveMoney,maxTradePriceMinor:positiveMoney,npcs:distinct(list(object({ownerId:id,openingBudgetMinor:minor}),1,1000),x=>x.ownerId)}),p=>p.founderShares<=p.maxIssued&&BigInt(p.minTradePriceMinor)<=BigInt(p.maxTradePriceMinor)&&p.npcs.every(n=>n.ownerId!==p.founderId),'invalid ownership or price policy');
const basis=object({accountingRevision:integer,accountingSha256:sha256,bookEquityMinor:signedMinor,payoffEquityMinor:signedMinor,availableCashMinor:minor,overdueLoans:integer,stockRevision:integer,multiplierBps:(v,p)=>integer(v,p,0,100000)});
const issue=object({type:enumeration(['issue']),eventId:id,atSimS:seconds,buyerId:id,shares:positive,basis});
export const DIVIDEND_POLICY='private-virtual-dividend-v1' as const;
export const DIVIDEND_PERIOD_S=7*86400;
const dividend=object({type:enumeration(['dividend']),eventId:id,atSimS:seconds,amountMinor:positiveMoney,basis});
const trade=object({type:enumeration(['trade']),eventId:id,atSimS:seconds,buyerId:id,sellerId:id,shares:positive,basis});
function event(v:unknown,p='event'){const r=record(v,p);if(r.type==='issue')return issue(v,p);if(r.type==='trade')return trade(v,p);if(r.type==='dividend')return dividend(v,p);return fail('unsupported equity event');}
const book=object({schemaVersion:version1,revision:integer,policy,events:distinct(list(event,0,10000),x=>x.eventId)});
type Book=Decoded<typeof book>;
export type FictionalEquityBook=ReadonlyTree<Book>;
function replay(input:unknown){
 const s=book(input),p=s.policy;if(s.revision!==s.events.length)fail('equity revision mismatch');
 p.npcs.sort((a,b)=>order(a.ownerId,b.ownerId));
 const holdings=new Map<string,number>([[p.founderId,p.founderShares]]),budgets=new Map(p.npcs.map(n=>[n.ownerId,BigInt(n.openingBudgetMinor)]));
 const receipts:{eventId:string;type:'issue'|'trade';atSimS:number;buyerId:string;shares:number;priceMinor:string;totalMinor:string;companyContributionMinor:string}[]=[];
 const dividends:{eventId:string;atSimS:number;amountMinor:string;allocations:{ownerId:string;amountMinor:string}[]}[]=[];
 let totalDividends=0n,founderDividends=0n;
 let issued=p.founderShares,now=Number(p.startSimS),contributions=0n,lastAccountingRevision=0;
 const openingBudget=[...budgets.values()].reduce((n,x)=>n+x,0n);
 for(const e of s.events){
  if(e.atSimS<now||e.basis.accountingRevision<lastAccountingRevision)fail('equity time or basis reversed');
  now=e.atSimS;lastAccountingRevision=e.basis.accountingRevision;
  if(e.type==='dividend'){
   if(p.policyId!==DIVIDEND_POLICY||issued===p.founderShares||e.basis.overdueLoans||BigInt(e.amountMinor)>BigInt(e.basis.availableCashMinor)||BigInt(e.basis.payoffEquityMinor)<=BigInt(e.amountMinor))fail('dividend is not eligible');
   if(dividends.length&&now-dividends.at(-1)!.atSimS<DIVIDEND_PERIOD_S)fail('dividend cooldown');
   const amount=BigInt(e.amountMinor),den=BigInt(issued);
   const allocations=[...holdings].filter(([,shares])=>shares>0).map(([ownerId,shares])=>{
    const units=amount*BigInt(shares);return {ownerId,value:units/den,remainder:units%den};
   }).sort((a,b)=>a.remainder===b.remainder?order(a.ownerId,b.ownerId):a.remainder>b.remainder?-1:1);
   const left=Number(amount-allocations.reduce((n,x)=>n+x.value,0n));
   const rows=allocations.map((a,i)=>{
    const paid=a.value+(i<left?1n:0n);
    if(a.ownerId===p.founderId)founderDividends+=paid;
    else budgets.set(a.ownerId,BigInt(budgets.get(a.ownerId)!)+paid);
    return {ownerId:a.ownerId,amountMinor:money(paid)};
   }).sort((a,b)=>order(a.ownerId,b.ownerId));
   dividends.push({eventId:e.eventId,atSimS:now,amountMinor:e.amountMinor,allocations:rows});
   totalDividends+=amount;
   money(totalDividends);money(founderDividends);for(const b of budgets.values())money(b);
   if([...budgets.values()].reduce((n,b)=>n+b,0n)+contributions+founderDividends!==openingBudget+totalDividends)fail('fictional dividend conservation');
   continue;
  }
  const buyer=budgets.get(e.buyerId)??fail('unknown fictional NPC buyer');
  let price:bigint;
  if(e.type==='issue'){
   if(BigInt(e.basis.payoffEquityMinor)<BigInt(p.minPayoffEquityMinor)||BigInt(e.basis.availableCashMinor)<BigInt(p.minAvailableCashMinor)||e.basis.overdueLoans)fail('IPO eligibility not met');
   const next=checkedAdd(issued,e.shares);
   if(next>p.maxIssued||BigInt(e.shares)*10000n>BigInt(next)*BigInt(p.maxIssueDilutionBps)||BigInt(p.founderShares)*10000n<BigInt(next)*BigInt(p.minFounderBps))fail('issuance or dilution limit');
   price=BigInt(p.subscriptionPriceMinor);issued=next;
  }else{
   if(e.buyerId===e.sellerId)fail('self trade prohibited');
   if(!budgets.has(e.sellerId))fail('unknown fictional NPC seller');
   const owned=holdings.get(e.sellerId)??0;if(owned<e.shares)fail('insufficient seller shares');
   const equity=BigInt(e.basis.bookEquityMinor);
   price=(equity>0n?equity:0n)*BigInt(e.basis.multiplierBps)/(10000n*BigInt(issued));
   if(price<BigInt(p.minTradePriceMinor)||price>BigInt(p.maxTradePriceMinor))fail('fictional trade price outside policy');
   holdings.set(e.sellerId,owned-e.shares);
  }
  const total=price*BigInt(e.shares);money(total);
  if(total>buyer)fail('insufficient fictional NPC budget');
  budgets.set(e.buyerId,buyer-total);
  if(e.type==='trade')budgets.set(e.sellerId,budgets.get(e.sellerId)!+total);else contributions+=total;
  holdings.set(e.buyerId,checkedAdd(holdings.get(e.buyerId)??0,e.shares));
  receipts.push({eventId:e.eventId,type:e.type,atSimS:e.atSimS,buyerId:e.buyerId,shares:e.shares,priceMinor:money(price),totalMinor:money(total),companyContributionMinor:money(e.type==='issue'?total:0n)});
  money(contributions);for(const b of budgets.values())money(b);
  if([...budgets.values()].reduce((n,b)=>n+b,0n)+contributions+founderDividends!==openingBudget+totalDividends)fail('fictional budget conservation');
 }
 const shares=decodeShareLedger({companyId:p.companyId,issued,holdings:[...holdings].filter(([,n])=>n>0).sort((a,b)=>order(a[0],b[0])).map(([ownerId,shares])=>({ownerId,shares}))});
 return {book:s,view:{label:'FICTIONAL_GAME_ONLY' as const,revision:s.revision,simTimeS:now,shares,npcBudgets:[...budgets].sort((a,b)=>order(a[0],b[0])).map(([ownerId,b])=>({ownerId,availableMinor:money(b)})),companyContributionsMinor:money(contributions),receipts,...(p.policyId===DIVIDEND_POLICY?{dividends,totalDividendsMinor:money(totalDividends),founderDividendsMinor:money(founderDividends)}:{})}};
}
export function createFictionalEquityBook(policy:unknown):FictionalEquityBook{return decodeFictionalEquityBook({schemaVersion:1,revision:0,policy,events:[]});}
export function decodeFictionalEquityBook(input:unknown):FictionalEquityBook{return freeze(replay(input).book);}
export function inspectFictionalEquityBook(input:unknown){return freeze(replay(input).view);}
/** Internal trusted candidate primitive. Company helper supplies the real R29
 * snapshot and stock multiplier; R29 independently reconciles issuance cash.
 * Persist only via aggregate CAS; save hashes are not external authentication. */
export function appendFictionalEquityEvent(input:unknown,expectedRevision:unknown,trustedEvent:unknown):FictionalEquityBook{
 const s=replay(input).book,e=event(trustedEvent);if(s.revision!==integer(expectedRevision))fail('STALE_EQUITY_REVISION');
 s.events.push(e);s.revision++;return decodeFictionalEquityBook(s);
}

/** No capital withdrawals or distributions of unposted borrowing/earnings. */
export function dividendLimit(input:{availableMinor:string;reserveMinor:string;profitMinor:string;paidMinor:string;payoffEquityMinor:string;unpostedInterestMinor:string}){
 const free=BigInt(input.availableMinor)-BigInt(input.reserveMinor);
 const retained=BigInt(input.profitMinor)-BigInt(input.paidMinor)-BigInt(input.unpostedInterestMinor);
 const equity=BigInt(input.payoffEquityMinor)-BigInt(input.reserveMinor);
 const values=[free,retained/2n,equity];
 const bound=values.reduce((n,x)=>x<n?x:n);
 return money(bound>0n?bound:0n);
}
