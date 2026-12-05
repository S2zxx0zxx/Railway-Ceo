import {useEffect,useState} from 'react';
import {companyRuleRows,decodePrivateBuildIdentity,type CompanyRulesControls,type PrivateBuildIdentity} from './company-build-rules';
import {OverlayBand} from './GameOverlay';
import './company-build-rules.css';

export function CompanyBuildRulesPanel({rules,onRecovery}:{rules:CompanyRulesControls;onRecovery:()=>void}){
 const [build,setBuild]=useState<PrivateBuildIdentity|null>(),[review,setReview]=useState(false),[name,setName]=useState(''),[ack,setAck]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const rows=companyRuleRows(rules.choice), current=rows.filter(row=>row.matches).length;
 useEffect(()=>{
  const controller=new AbortController();
  fetch('./build-id.json',{cache:'no-store',signal:controller.signal})
   .then(r=>{if(!r.ok)throw Error('Build metadata unavailable');return r.json();})
   .then(decodePrivateBuildIdentity).then(x=>{if(!controller.signal.aborted)setBuild(x);})
   .catch(()=>{if(!controller.signal.aborted)setBuild(null);});
  return ()=>controller.abort();
 },[]);
 const launch=async()=>{
  if(busy||!ack||!review)return;
  setBusy(true);setError('');
  try{await rules.onCreateIsolated(name);}
  catch(e){setError(e instanceof Error?e.message:String(e));}
  finally{setBusy(false);}
 };
 return <>
  <OverlayBand>Build and company rules</OverlayBand>
  <section className="rc-company-rules" aria-label="Build and company rules">
   <dl>
    <div><dt>Packaged build</dt><dd>{build?build.buildId:build===null?'Unavailable':'Reading packaged build…'}</dd></div>
    {build&&<div><dt>Source commit</dt><dd><code>{build.sourceCommit}</code></dd></div>}
    <div><dt>Company save</dt><dd>{rules.slot==='original'?'Original company':'Separate company'}</dd></div>
    <div><dt>Save configuration</dt><dd><code>{rules.configurationSha256}</code></dd></div>
    <div><dt>Current rule versions</dt><dd>{current} / {rows.length}</dd></div>
   </dl>
   {current<rows.length&&<p>This save keeps its original rules. Updating the APK does not change already-saved company rules.</p>}
   <details><summary>Compare saved and current rules</summary>
    <ul>{rows.map(row=><li key={row.key}><strong>{row.label}</strong><small>{row.matches?'Current version':row.saved===null?'Latest version not in this save':`Older save version: ${row.saved}`}</small></li>)}</ul>
   </details>
   <p>These are configured versions, not a list of features already unlocked in your company.</p>
   {rules.hasAlternateProfile&&<button type="button" className="rc-menu-button" disabled={busy} onClick={()=>{setError('');try{rules.onSwitchProfile();}catch(e){setError(e instanceof Error?e.message:String(e));}}}>{rules.slot==='original'?'Open separate company':'Return to original company'}</button>}
   {current<rows.length&&rules.canCreateIsolated&&!review&&<button type="button" className="rc-menu-button" onClick={()=>setReview(true)}>Review starting a separate company</button>}
   {current<rows.length&&!rules.canCreateIsolated&&!rules.hasAlternateProfile&&<p>Keep playing this save. Starting a separate current-rules company is unavailable on this installation.</p>}
   {review&&<form onSubmit={e=>{e.preventDefault();void launch();}} aria-label="Review separate company" aria-busy={busy}>
    <strong>Start a separate company with current rules</strong>
    <p>Your original company stays unchanged. The separate company starts with ₹10,00,000 and one starter locomotive, using the same start station and difficulty. No balance, assets, trips or progress transfer.</p>
    <label htmlFor="rc-rules-company-name">Separate company name</label>
    <input id="rc-rules-company-name" required maxLength={40} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/>
    <label className="rc-company-rules-ack"><input type="checkbox" checked={ack} disabled={busy} onChange={e=>setAck(e.target.checked)}/>I understand this creates a new save and does not migrate my original company.</label>
    <div className="rc-company-rules-actions">
     <button type="button" className="rc-menu-button rc-menu-subtle" disabled={busy} onClick={onRecovery}>Back up original save</button>
     <button type="submit" className="rc-menu-button" disabled={!ack||!name.trim()||busy}>{busy?'Creating separate save…':'Create and open separate company'}</button>
     <button type="button" className="rc-menu-button rc-menu-subtle" disabled={busy} onClick={()=>{setReview(false);setAck(false);setError('');}}>Cancel</button>
    </div>
   </form>}
   {error&&<p role="alert">{error}</p>}
  </section>
 </>;
}
