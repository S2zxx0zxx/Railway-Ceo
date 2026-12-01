import type {ClockSample,OfflineClock} from './index';
// Only the exact storage CAS error proves this proposal did not publish.
export function isDefiniteStaleRevision(e:unknown):boolean{
 return e instanceof Error&&e.message==='R39: STALE_DURABLE_REVISION';
}
// Only after a definite CAS loss and fresh authenticated head: don't credit
// an already consumed wall interval or re-anchor the winning host's session.
export function catchupResumeSample(sample:ClockSample|null,clock:OfflineClock|undefined):ClockSample|null{
 return sample&&(!clock||sample.wallMs>clock.wallHighMs)?sample:null;
}
