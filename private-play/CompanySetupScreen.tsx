import { useEffect, useRef, useState } from 'react';
import { Lightbulb, ArrowRight, ArrowUp, ChevronDown } from 'lucide-react';
import type { IndianDifficulty, IndianHubId } from '../src/rail/guest/private-indian-scenarios';
import { STATIONS, SUGGESTED_NAMES, SUPPORTED_COUNTRY, canContinue, nextSuggestion } from './company-setup-model.mjs';
import './company-setup.css';

export type CompanyDraft = { companyName: string; country: typeof SUPPORTED_COUNTRY | ''; baseStationId: IndianHubId | ''; difficulty: IndianDifficulty | '' };
export type CompanySetup = { companyName: string; country: typeof SUPPORTED_COUNTRY; baseStationId: IndianHubId; difficulty: IndianDifficulty };

export function CompanyHeader() {
  return <><div className="rc-create-top"/><header className="rc-create-brand" aria-label="Railway CEO">
    <div><span>RAILWAY</span><strong>CEO</strong></div><img src="./branding/loading-emblem.webp" alt="" width="192" height="154"/>
  </header></>;
}

export function CompanySetupScreen({ draft, onChange, onNext }: { draft: CompanyDraft; onChange: (draft: CompanyDraft) => void; onNext: (value: CompanySetup) => void }) {
  const [stationOpen,setStationOpen]=useState(false);
  const [difficultyHelp,setDifficultyHelp]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const stationButton=useRef<HTMLButtonElement>(null);
  const countrySelect=useRef<HTMLSelectElement>(null);
  const chosen=STATIONS.find(s=>s.id!==null&&s.id===draft.baseStationId);
  const eligible=canContinue(draft.companyName,draft.country,draft.baseStationId,draft.difficulty);
  useEffect(()=>{
    const el=dialog.current;
    if(!el)return;
    if(stationOpen&&!el.open)el.showModal();
    if(!stationOpen&&el.open)el.close();
  },[stationOpen]);
  const dismiss=()=>{setStationOpen(false);stationButton.current?.focus();};
  function suggestStation(){
    const available=STATIONS.flatMap(s=>s.id===null?[]:[s.id]);
    const next=nextSuggestion<IndianHubId|''>(available,draft.baseStationId);
    if(next)onChange({...draft,baseStationId:next});
  }
  return <main className="rc-create" aria-label="Create company">
    <CompanyHeader/>
    <div className="rc-create-language"><label><span className="rc-sr">Language</span><select aria-label="Language" defaultValue="en"><option value="en">English</option></select><ChevronDown size={16} aria-hidden="true"/></label></div>
    <form className="rc-create-form" onSubmit={e=>{e.preventDefault();if(eligible&&draft.country)onNext({companyName:draft.companyName.trim(),country:draft.country,baseStationId:draft.baseStationId as IndianHubId,difficulty:draft.difficulty as IndianDifficulty});}}>
      <h1>CREATE COMPANY</h1>
      <p className="rc-create-intro">Do you have what it takes to own and run a railway company?</p>
      <div className="rc-create-fields">
        <div className="rc-name-row"><input aria-label="Company name" placeholder="Company name" maxLength={40} required autoComplete="organization" value={draft.companyName} onChange={e=>onChange({...draft,companyName:e.target.value})}/><button type="button" aria-label="Suggest company name" onClick={()=>onChange({...draft,companyName:nextSuggestion(SUGGESTED_NAMES,draft.companyName)??draft.companyName})}><Lightbulb aria-hidden="true"/></button></div>
        <select className="rc-country" ref={countrySelect} aria-label="Country" required value={draft.country} onChange={e=>onChange({...draft,country:e.target.value===SUPPORTED_COUNTRY?SUPPORTED_COUNTRY:'',baseStationId:''})}>
          <option value="">Select country</option><option value={SUPPORTED_COUNTRY}>India</option>
        </select>
        <div className="rc-station-row"><button type="button" ref={stationButton} aria-haspopup="dialog" aria-expanded={stationOpen} onClick={()=>{if(draft.country)setStationOpen(true);else countrySelect.current?.reportValidity();}}>{chosen?.label??'Select station'}</button><button type="button" aria-label="Suggest available station" onClick={()=>{if(draft.country)suggestStation();else countrySelect.current?.reportValidity();}}><Lightbulb aria-hidden="true"/></button></div>
      </div>
      <fieldset className="rc-difficulty"><legend>Select difficulty</legend><div>
        <button type="button" aria-pressed={draft.difficulty==='easy'} onClick={()=>onChange({...draft,difficulty:'easy'})}>Easy</button>
        <button type="button" className="rc-difficulty-help" aria-label="Difficulty information" aria-expanded={difficultyHelp} onClick={()=>setDifficultyHelp(v=>!v)}><ArrowUp size={19} aria-hidden="true"/></button>
        <button type="button" aria-pressed={draft.difficulty==='realism'} onClick={()=>onChange({...draft,difficulty:'realism'})}>Realism</button>
      </div>{difficultyHelp&&<p className="rc-difficulty-copy">Both modes start with ₹10,00,000 in spendable cash and one starter train. Easy offers commuter grants and gentler price changes. Realism adds ticket audits and tighter margins.</p>}</fieldset>
      <button className="rc-next" type="submit" disabled={!eligible}>Select locomotive <ArrowRight size={20} aria-hidden="true"/></button>
    </form>
    <dialog className="rc-station-dialog" ref={dialog} aria-labelledby="rc-station-title" onCancel={e=>{e.preventDefault();dismiss();}} onClose={()=>setStationOpen(false)} onClick={e=>{if(e.target===dialog.current)dismiss();}}>
      <div className="rc-station-list"><h2 id="rc-station-title">Select station <span className="rc-radio" aria-hidden="true"/></h2>
        {STATIONS.map(s=>{const id=s.id;return id===null
          ? <div className="rc-station-unavailable" key={s.label}><span>{s.label}<small>Not available yet</small></span><span className="rc-radio" aria-hidden="true"/></div>
          : <button key={s.label} type="button" aria-pressed={id===draft.baseStationId} onClick={()=>{onChange({...draft,baseStationId:id});dismiss();}}><span>{s.label}{s.detail&&<small>{s.detail}</small>}</span><span className="rc-radio" aria-hidden="true"/></button>;
        })}
      </div>
    </dialog>
  </main>;
}
