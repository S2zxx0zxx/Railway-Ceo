import type {prepareDispatch} from '../dispatch';
import {autoSettlementCommandId,checkClock,type OfflineClock,type OfflinePolicy} from './index';
type Controller=Awaited<ReturnType<Awaited<ReturnType<typeof prepareDispatch>>['open']>>;
const fail=(s:string):never=>{throw Error('R40: '+s);};
const due=(c:Controller)=>c.snapshot().pendingEvents.some(e=>e.simTimeS<=c.snapshot().simTimeS);
const arrived=(c:Controller)=>c.arrivedTripIds();
export const pending=(c:Controller,clock:OfflineClock)=>c.snapshot().simTimeS<clock.targetSimS||due(c)||(clock.policy.autoSettleArrivals&&arrived(c).length>0);
export async function runCatchupBatch(c:Controller,clock:OfflineClock,p:OfflinePolicy,measurement?:{check:()=>void;terminalProof?:(total:number)=>void}){
    checkClock(clock,p,c.snapshot().simTimeS);
    const start=c.snapshot().simTimeS, target=start+Math.min(p.maxBatchSimS,clock.targetSimS-start);
    let remaining=p.maxBatchEvents;const processed:string[]=[],settled:string[]=[];
    // The arrival list and ID set depend on movement events, not on a
    // successful settlement deleting exactly its own member. Reuse them only
    // across the consecutive same-second terminal steps they describe.
    let ready:readonly string[]|null=null,index=0,occupied:Set<string>|null=null;
    const invalidate=()=>{ready=null;index=0;occupied=null;};
    while(remaining>0){
      measurement?.check();
      const s=c.snapshot(),next=s.pendingEvents[0];
      if(due(c)){
        invalidate();
        const r=await c.advance(s.simTimeS,remaining,s.checksum);processed.push(...r.processed);remaining-=r.processed.length;
        if(!r.processed.length)fail('due event made no progress');
        continue;
      }
      if(p.autoSettleArrivals){
        ready??=arrived(c);const trip=ready[index];
        if(trip){
          // A legacy save may already contain the predictable base ID.
          // Choose the same first unused ID without rescanning all histories.
          occupied??=new Set([...s.state.receipts,...s.state.closures,...s.state.fleetHistory].map(x=>x.commandId));
          const commandId=autoSettlementCommandId(trip,occupied);
          await c.settle({commandId,tripId:trip},s.checksum);
          occupied.add(commandId);index++;settled.push(trip);remaining--;
          if(measurement?.terminalProof)measurement.terminalProof(c.snapshot().state.closures.length);
          measurement?.check();continue;
        }
      }
      if(s.simTimeS>=target)break;
      // Stop at next actual event to settle at canonical arrival, independent of batch partition.
      invalidate();
      const at=Math.min(target,next?.simTimeS??target),r=await c.advance(at,remaining,s.checksum);
      processed.push(...r.processed);remaining-=r.processed.length;
      if(r.snapshot.simTimeS===s.simTimeS&&!r.processed.length)fail('clock batch made no progress');
    }
    return {fromSimS:start,toSimS:c.snapshot().simTimeS,targetSimS:clock.targetSimS,processed,settled,complete:!pending(c,clock)};
  }
