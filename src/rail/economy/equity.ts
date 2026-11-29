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
const policy=refine(object({policyId:id,companyId:id,startSimS:seconds,founderId:id,founderShares:positive,maxIssued:positive,minFounderBps:basisPoints,maxIssueDilutionBps:basisPoints,minPayoffEquityMinor:minor,minAvailableCashMinor:minor,subscriptionPriceMinor:positiveMoney,minTradePriceMinor:positiveMoney,maxTradePriceMinor:positiveMoney,npcs:distinct(list(object({ownerId:id,openingBudgetMinor:minor}),1,1000),x=>x.ownerId)}),p=>p.founderShares<=p.maxIssued&&BigInt(p.minTradePriceMinor)<=BigInt(p.maxTradePriceMinor)&&p.npcs.every(n=>n.ownerId!==p.founderId),'invalid ownership or price policy');
const basis=object({accountingRevision:integer,accountingSha256:sha256,bookEquityMinor:signedMinor,payoffEquityMinor:signedMinor,availableCashMinor:minor,overdueLoans:integer,stockRevision:integer,multiplierBps:(v,p)=>integer(v,p,0,100000)});
const issue=object({type:enumeration(['issue']),eventId:id,atSimS:seconds,buyerId:id,shares:positive,basis});
const trade=object({type:enumeration(['trade']),eventId:id,atSimS:seconds,buyerId:id,sellerId:id,shares:positive,basis});
function event(v:unknown,p='event'){const r=record(v,p);if(r.type==='issue')return issue(v,p);if(r.type==='trade')return trade(v,p);return fail('unsupported equity event');}
const book=object({schemaVersion:version1,revision:integer,policy,events:distinct(list(event,0,10000),x=>x.eventId)});
type Book=Decoded<typeof book>;
export type FictionalEquityBook=ReadonlyTree<Book>;
function replay(input:unknown){
 const s=book(input),p=s.policy;if(s.revision!==s.events.length)fail('equity revision mismatch');
 p.npcs.sort((a,b)=>order(a.ownerId,b.ownerId));
 const holdings=new Map<string,number>([[p.founderId,p.founderShares]]),budgets=new Map(p.npcs.map(n=>[n.ownerId,BigInt(n.openingBudgetMinor)]));
 const receipts:{eventId:string;type:'issue'|'trade';atSimS:number;buyerId:string;shares:number;priceMinor:string;totalMinor:string;companyContributionMinor:string}[]=[];
 let issued=p.founderShares,now=Number(p.startSimS),contributions=0n,lastAccountingRevision=0;
 const openingBudget=[...budgets.values()].reduce((n,x)=>n+x,0n);
 for(const e of s.events){
  if(e.atSimS<now||e.basis.accountingRevision<lastAccountingRevision)fail('equity time or basis reversed');
  now=e.atSimS;lastAccountingRevision=e.basis.accountingRevision;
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
  if([...budgets.values()].reduce((n,b)=>n+b,0n)+contributions!==openingBudget)fail('fictional budget conservation');
 }
 const shares=decodeShareLedger({companyId:p.companyId,issued,holdings:[...holdings].filter(([,n])=>n>0).sort((a,b)=>order(a[0],b[0])).map(([ownerId,shares])=>({ownerId,shares}))});
 return {book:s,view:{label:'FICTIONAL_GAME_ONLY' as const,revision:s.revision,simTimeS:now,shares,npcBudgets:[...budgets].sort((a,b)=>order(a[0],b[0])).map(([ownerId,b])=>({ownerId,availableMinor:money(b)})),companyContributionsMinor:money(contributions),receipts}};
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
