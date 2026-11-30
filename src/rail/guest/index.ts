import Dexie from 'dexie';
import {createRailwayStore} from '../persistence';
import {createOfflineRunner} from '../offline/lifecycle';
import type {prepareDispatch} from '../dispatch';
type Runtime=Awaited<ReturnType<typeof prepareDispatch>>;
export const RAILWAY_SAVE_NAMESPACE='railway-ceo-save-v1';
export type GuestScenario={runtime:Runtime;limits:unknown;offlinePolicy:unknown;startSimS:number;seed:number;opening:unknown;workerTimeoutMs:number};
export function createGuestSession(s:GuestScenario,options:{qaDatabaseName?:string;privatePlayDatabaseName?:string;allowPrivateMap?:boolean}={}){
 const databaseName=options.qaDatabaseName??options.privatePlayDatabaseName??RAILWAY_SAVE_NAMESPACE;
 if(options.qaDatabaseName&&!/^r47-qa-[a-z0-9-]+$/.test(options.qaDatabaseName))throw Error('R47: invalid QA namespace');
 if(options.privatePlayDatabaseName&&!/^railway-private-[a-z0-9-]+$/.test(options.privatePlayDatabaseName))throw Error('Private play: invalid save namespace');
 const store=createRailwayStore(s.runtime,s.limits,{databaseName,offlinePolicy:s.offlinePolicy});
 const runner=createOfflineRunner(s.runtime,s.limits,{databaseName,offlinePolicy:s.offlinePolicy,workerTimeoutMs:s.workerTimeoutMs,mode:'worker'});
 // Never initialize in response to arbitrary open failure. Only an explicit
 // guest action and a truly empty company slot can create a new save.
 async function startGuest(){const status=await store.presence();if(status!=='absent')throw Error('R47: existing or incomplete guest save; resume or recover instead');return store.initialize(s.startSimS,s.seed,s.opening);}
 async function resume(){if(await store.presence()!=='present')throw Error('R47: no complete guest save');return store.open();}
 const mapSource=options.qaDatabaseName
  ?Object.freeze({scope:'SYNTHETIC_QA' as const,graph:s.runtime.graph,catalog:s.runtime.catalog,templates:s.runtime.workerRecipe.config.templates})
  :options.allowPrivateMap
  ?Object.freeze({scope:'PROVISIONAL_CORRIDOR_MAP' as const,graph:s.runtime.graph,catalog:s.runtime.catalog,templates:s.runtime.workerRecipe.config.templates})
  :null;
 async function resetPrivateSave(){if(!options.privatePlayDatabaseName)throw Error('Private reset restricted to private play database');runner.close();store.close();await Dexie.delete(databaseName);}
 return Object.freeze({store,runner,startGuest,resume,mapSource,companyId:s.runtime.companyId,configurationSha256:s.runtime.configurationSha256,resetPrivateSave:options.privatePlayDatabaseName?resetPrivateSave:undefined,close(){runner.close();store.close();}});
}
export type GuestSession=ReturnType<typeof createGuestSession>;
