// C23 foreground host adapter. One wake at a time; timer ticks never queue
// stale wall samples, lifecycle/manual wakes can request one trailing wake.
// Unknown commit errors suspend automatic wake until an explicit request.
export function createWakeCoalescer(run:()=>Promise<unknown>,onError:(e:unknown)=>void){
 let running=false,trailing=false,disposed=false,paused=false;
 async function drain(){
  running=true;
  try{do{trailing=false;await run();}while(trailing&&!disposed);}
  catch(e){trailing=false;paused=true;if(!disposed)onError(e);}
  finally{running=false;}
 }
 return Object.freeze({
  request(explicit=false){if(disposed||paused&&!explicit)return; if(explicit)paused=false;if(running){if(explicit)trailing=true;return;}void drain();},
  dispose(){disposed=true;trailing=false;},
  status:()=>({running,paused,disposed})
 });
}
