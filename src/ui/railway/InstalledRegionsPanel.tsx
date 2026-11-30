import {useEffect,useRef,useState} from 'react';
import type {createInstalledMapHost} from '../../rail/map/installed-session';
import type {RailGraph} from '../../rail/graph';
export type RegionHost=Awaited<ReturnType<typeof createInstalledMapHost>>;
type Inventory=Awaited<ReturnType<RegionHost['list']>>;
export function InstalledRegionsPanel({host,graph,disabled=false}:{host:RegionHost;graph:RailGraph;disabled?:boolean}){
 const [inventory,setInventory]=useState<Inventory>(),[error,setError]=useState(''),[busy,setBusy]=useState(false);const lock=useRef(false);
 useEffect(()=>{let live=true;void host.list().then(v=>{if(live)setInventory(v);},e=>{if(live)setError(String(e));});return()=>{live=false;};},[host]);
 async function run(fn:()=>Promise<unknown>){if(lock.current||disabled)return;lock.current=true;setBusy(true);setError('');try{await fn();setInventory(await host.list());}catch(e){setError(String(e));}finally{lock.current=false;setBusy(false);}}
 const active=inventory?.installed.find(x=>x.regionId===graph.regionId&&x.active);
 const approved=inventory?.available.filter(x=>!x.syntheticOnly&&x.regionId===graph.regionId&&x.graphSha256===graph.graphSha256)??[];
 return <section className="rf-card" aria-label="Installed region controls"><h2>Offline region packages</h2><p>Only signed packages matching this company's exact graph are eligible. Existing active region replacement and deletion are disabled until save migration is approved.</p>
 {active&&<p role="status">Active: {active.regionId} · {active.version} · {active.corrupted?'Corrupted':active.approved&&active.graphSha256===graph.graphSha256&&!active.syntheticOnly?'Verified package identity':'Incompatible'}</p>}
 {approved.map(p=><div className="rf-sub" key={p.manifestSha256}><p>{p.regionId} · {p.version} · {p.bytes.toLocaleString()} bytes</p><button disabled={busy||disabled||!!active} onClick={()=>void run(()=>host.installForGraph(p.manifestSha256,graph))}>Install approved offline region</button></div>)}
 {!approved.length&&<p>No matching approved regional package.</p>}<button disabled={busy||disabled} onClick={()=>void run(()=>host.list())}>Refresh regions</button><button disabled={busy||disabled} onClick={()=>void run(()=>host.recover())}>Recover interrupted region installation</button>{error&&<p role="alert">{error}</p>}</section>;
}
