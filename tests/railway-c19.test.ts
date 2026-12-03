import {describe,it,expect} from 'vitest';
import {createLiquidityBook,decodeLiquidityBook,inspectLiquidityBook,applyLiquidityEvent,prepareOrdinaryBorrow,inspectLoanDefaultsAt,type LiquidityBook} from '../src/rail/economy/liquidity';
const offer=(offerId='o1',extra:Record<string,unknown>={})=>({offerId,lenderId:'fictional-lender',validFromSimS:0,expiresAtSimS:500,minPrincipalMinor:'100',maxPrincipalMinor:'10000',interestBps:100,termS:300,installmentPeriodS:100,earlyRepayment:'allowed',minAvailableCashMinor:'500',...extra});
const policy=(extra:Record<string,unknown>={})=>({creditLimitMinor:'20000',maxInterestBps:1000,interestPeriodS:100,maxTermS:1000,ordinary:{offers:[offer(),offer('o2')],maxActiveLoans:2,maxReservationOverrunMinor:'100'},...extra});
const make=(cash='10000',p:unknown=policy())=>createLiquidityBook(cash,0,p);
const apply=(b:LiquidityBook,event:unknown,commandId='cmd'+b.revision,expectedRevision=b.revision)=>applyLiquidityEvent(b,{expectedRevision,commandId,event});
const preview=(b:LiquidityBook,offerId='o1',loanId='l1',atSimS=0,principalMinor='9000')=>prepareOrdinaryBorrow(b,{offerId,loanId,atSimS,principalMinor});
const borrow=(b:LiquidityBook,...args:Parameters<typeof preview> extends [unknown,...infer P]?P:never)=>apply(b,preview(b,...args).action);
const advance=(b:LiquidityBook,atSimS:number)=>apply(b,{type:'advance',atSimS});
const repay=(b:LiquidityBook,amountMinor:string,atSimS:number,loanId='l1')=>apply(b,{type:'repay',atSimS,loanId,amountMinor});
const v=inspectLiquidityBook;
const copy=<T>(x:T):T=>JSON.parse(JSON.stringify(x)) as T;
describe('C19 ordinary fictional lender offers',()=>{
 it('locks exact offer terms and principal without modifying opening book',()=>{const a=make(),q=preview(a),b=apply(a,q.action);expect(q.action).toMatchObject({offerId:'o1',principalMinor:'9000',maturityS:300,interestBps:100});expect(v(b)).toMatchObject({cashMinor:'19000',principalOutstandingMinor:'9000'});expect(v(a).cashMinor).toBe('10000');expect(v(b).loans[0].schedule).toMatchObject({nextDueSimS:100,principalDueMinor:'0',overdue:false});});
 it('rejects direct unoffered or altered loan, expiry, and out-of-range principal',()=>{const b=make(),q=preview(b).action;const {offerId:_,...raw}=q;for(const x of [raw,{...q,interestBps:1},{...q,maturityS:301},{...q,principalMinor:'10001'},{...q,atSimS:500,maturityS:800}])expect(()=>apply(b,x)).toThrow();expect(()=>preview(b,'missing')).toThrow('authorized');});
 it('single-use offer survives payoff and stale revision cannot borrow twice',()=>{const a=make(),q=preview(a).action,b=apply(a,q),c=repay(b,'9000',0);expect(()=>preview(c,'o1','new')).toThrow('already used');expect(()=>apply(b,preview(b,'o2','l2').action,'new',0)).toThrow('STALE');expect(apply(b,q,'cmd0',0)).toEqual(b);});
 it('eligibility uses unreserved cash and active loan limit',()=>{const a=apply(make(),{type:'reserve',atSimS:0,reservationId:'r',amountMinor:'9600'});expect(()=>preview(a)).toThrow('eligibility');const b=borrow(make('10000',policy({ordinary:{...policy().ordinary,maxActiveLoans:1}})));expect(()=>preview(b,'o2','l2')).toThrow('eligibility');});
 it('shared credit limit and immutable offer policy validate on replay',()=>{const a=borrow(make('10000',policy({creditLimitMinor:'10000'})));expect(()=>preview(a,'o2','l2',0,'2000')).toThrow('credit limit');expect(()=>make('10000',policy({ordinary:{...policy().ordinary,offers:[offer('bad',{termS:301})]}}))).toThrow();});
 it('scheduled principal due, interest-first payment, and overdue borrowing lock',()=>{const a=borrow(make()),b=advance(a,100);expect(v(b).loans[0].schedule).toMatchObject({principalDueMinor:'3000',overduePrincipalMinor:'3000',overdue:true,nextDueSimS:200});expect(()=>preview(b,'o2','l2',100)).toThrow('overdue');const c=repay(b,'3090',100);expect(v(c).loans[0]).toMatchObject({principalPaidMinor:'3000',interestPaidMinor:'90',schedule:{overdue:false,overduePrincipalMinor:'0'}});expect(v(advance(c,200)).interestOutstandingMinor).toBe('60');});
 it('due-only policy rejects premature principal but allows due amount',()=>{const a=borrow(make('10000',policy({ordinary:{...policy().ordinary,offers:[offer('o1',{earlyRepayment:'due-only'}),offer('o2')]}})));expect(()=>repay(a,'1',0)).toThrow('early principal');expect(()=>repay(a,'3091',100)).toThrow('early principal');expect(v(repay(a,'3090',100)).principalOutstandingMinor).toBe('6000');});
 it('fractional installment rounding and final maturity are exact',()=>{const a=borrow(make(),'o1','l1',0,'101'),b=advance(a,100);expect(v(b).loans[0].schedule?.principalDueMinor).toBe('33');const c=advance(b,300);expect(v(c).loans[0].schedule?.principalDueMinor).toBe('101');expect(v(c).loans[0].status).toBe('matured-unpaid');const d=repay(c,v(c).totalPayoffMinor,300);expect(v(d).totalPayoffMinor).toBe('0');});
 it('overrun capped and other reservation untouched; cancellation releases only own cash',()=>{let a=apply(make(),{type:'reserve',atSimS:0,reservationId:'a',amountMinor:'3000'});a=apply(a,{type:'reserve',atSimS:0,reservationId:'b',amountMinor:'5000'});const close=(actualMinor:string,outcome='settled')=>({type:'close',atSimS:0,reservationId:'a',actualMinor,outcome});expect(()=>apply(a,close('3101'))).toThrow('overrun');const b=apply(a,close('3100'));expect(v(b)).toMatchObject({cashMinor:'6900',reservedCashMinor:'5000',availableCashMinor:'1900'});expect(v(apply(a,close('0','released'))).reservedCashMinor).toBe('5000');});
 it('deterministic replay, repayment overflow and maturity overflow reject',()=>{const a=borrow(make()),b=repay(a,'3090',100);expect(decodeLiquidityBook(copy(b))).toEqual(b);expect(v(copy(b))).toEqual(v(b));expect(()=>repay(a,'999999',100)).toThrow('exceeds debt');expect(()=>preview(make(),'o1','l1',Number.MAX_SAFE_INTEGER)).toThrow('overflow');});
});

it('assesses canonical-time installments before the accounting clock posts again',()=>{
 const book=borrow(make(),'o1','l1',0,'9000');
 const before=JSON.stringify(book);
 expect(inspectLoanDefaultsAt(book,99)).toMatchObject({maturedUnpaidLoans:0,overdueInstallments:0,defaultedLoans:0});
 expect(inspectLoanDefaultsAt(book,100)).toMatchObject({maturedUnpaidLoans:0,overdueInstallments:1,defaultedLoans:1});
 expect(inspectLoanDefaultsAt(book,300)).toMatchObject({maturedUnpaidLoans:1,overdueInstallments:1,defaultedLoans:1});
 expect(inspectLoanDefaultsAt(book,300).totalPayoffMinor).toBe(v(advance(book,300)).totalPayoffMinor);
 expect(JSON.stringify(book)).toBe(before);
});
