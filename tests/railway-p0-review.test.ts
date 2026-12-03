import {describe,expect,it,vi} from 'vitest';
import {createLocalClockTrail} from '../src/rail/offline/local-clock-trail';
import {confirmReviewed} from '../src/ui/railway/confirm-reviewed';

const command={requestId:'unique-review',kind:'finance',input:{action:{type:'purchase',unit:'mL',quantity:'1000'}}};
const old={revision:2,tag:'old'},current={revision:3,tag:'current'};
const local=createLocalClockTrail();local.record(old,current);
const review={cursor:old,result:{debitMinor:'9100',availableAfterMinor:'990900'}};
function fixture(){
 const receipt={replayed:false} as Awaited<ReturnType<Parameters<typeof confirmReviewed>[0]['execute']>>;
 const store={
  reconcileRequest:vi.fn<Parameters<typeof confirmReviewed>[0]['reconcileRequest']>().mockResolvedValue(null),
  checkManagement:vi.fn<Parameters<typeof confirmReviewed>[0]['checkManagement']>().mockResolvedValue({ok:true,result:review.result}),
  execute:vi.fn<Parameters<typeof confirmReviewed>[0]['execute']>().mockResolvedValue(receipt),
 };
 return {store,receipt};
}
describe('P0 monotonic menus: authenticated economic confirmation',()=>{
 it('permits a harmless clock revision using the exact new CAS cursor and the same request ID',async()=>{
  const {store,receipt}=fixture();
  expect(await confirmReviewed(store,command,review,current,undefined,local.covers)).toEqual({kind:'committed',receipt});
  expect(store.checkManagement).toHaveBeenCalledWith(command,current);
  expect(store.execute).toHaveBeenCalledExactlyOnceWith(command,current);
 });
 it('requires another explicit review on changed transaction terms',async()=>{
  const {store}=fixture(),result={debitMinor:'9450',availableAfterMinor:'990550'};
  store.checkManagement.mockResolvedValue({ok:true,result});
  expect(await confirmReviewed(store,command,review,current,undefined,local.covers)).toEqual({kind:'review',cursor:current,result});
  expect(store.execute).not.toHaveBeenCalled();
 });
 it('reconciles a prior durable request and never resubmits it',async()=>{
  const {store,receipt}=fixture(),existing={...receipt,replayed:true};
  store.reconcileRequest.mockResolvedValue(existing);
  expect(await confirmReviewed(store,command,review,current,undefined,local.covers)).toEqual({kind:'committed',receipt:existing});
  expect(store.checkManagement).not.toHaveBeenCalled();
  expect(store.execute).not.toHaveBeenCalled();
 });
 it('does not issue a new command on failed preflight or ambiguous CAS outcome',async()=>{
  const {store}=fixture();
  store.checkManagement.mockResolvedValueOnce({ok:false,reason:'invalid settled term'});
  await expect(confirmReviewed(store,command,review,current,undefined,local.covers)).rejects.toThrow('invalid settled term');
  expect(store.execute).not.toHaveBeenCalled();
  store.execute.mockRejectedValueOnce(Error('STALE_DURABLE_REVISION'));
  await expect(confirmReviewed(store,command,review,current,undefined,local.covers)).rejects.toThrow('STALE_DURABLE_REVISION');
  expect(store.execute).toHaveBeenCalledExactlyOnceWith(command,current);
 });
 it('rejects an outside cursor, even when the displayed price is unchanged',async()=>{
  const {store}=fixture();
  const external={revision:4,tag:'external'},later={revision:5,tag:'later-own'};
  const trail=createLocalClockTrail();
  trail.record(old,current);trail.record(external,later);
  expect(trail.covers(old,current)).toBe(true);
  expect(trail.covers(old,later)).toBe(false);
  expect(trail.covers(old,{revision:3,tag:'another-tab'})).toBe(false);
  await expect(confirmReviewed(store,command,review,later,undefined,trail.covers)).rejects.toThrow('STALE_DURABLE_REVISION');
  await expect(confirmReviewed(store,command,review,current)).rejects.toThrow('STALE_DURABLE_REVISION');
  expect(store.checkManagement).not.toHaveBeenCalled();expect(store.execute).not.toHaveBeenCalled();
 });
});
