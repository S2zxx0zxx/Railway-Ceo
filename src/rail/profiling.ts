/** F01: opt-in, local-only observation. No game values or authority enter the observer.
 * No observer is installed by the production composition root. Instrumentation
 * failure must not alter a domain result, authentication or transaction. */
export type RailwayProfileObserver=(stage:string)=>()=>void;
let observer:RailwayProfileObserver|undefined;
const noop=()=>{};
export function installRailwayProfile(next:RailwayProfileObserver){
 if(observer)throw Error('Railway profile observer already installed');
 observer=next;return ()=>{if(observer===next)observer=undefined;};
}
export function beginRailwayProfile(stage:string):()=>void{
 if(!observer)return noop;
 try{const end=observer(stage);return ()=>{try{end();}catch{/* diagnostic failure only */}};}catch{return noop;}
}
