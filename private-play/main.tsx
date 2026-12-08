import {isPlayableNetworkRevision,type PlayableNetworkRevision} from '../src/rail/guest/playable-network';
import {PRIVATE_LONG_SAVE} from '../src/rail/offline/private-save-profile';
import {PRIVATE_PAID_MISSIONS} from '../src/rail/progression/paid-missions';
import {PRIVATE_FLEET_PROGRESS} from '../src/rail/progression/fleet-progress';
import {PRIVATE_CAPEX_INDEX} from '../src/rail/economy/region-index';
import {PRIVATE_MARKET_VALUATION} from '../src/rail/economy/private-market-valuation';
import {PRIVATE_GAME_IPO,DIVIDEND_POLICY} from '../src/rail/economy/equity';
import {PRIVATE_WEAR_LINER} from '../src/rail/economy/reliability-refit';
import { BOOKING_LOAD_WEAR, LOCKED_PAID_REFUNDS, SALE_DATE_VALUATION, PRIVATE_FUTURE_RESERVATION, PRIVATE_FEEDER_STORAGE, PRIVATE_FAIR_TIMETABLE } from '../src/rail/dispatch';
import {NEW_PRIVATE_COMPANY_POLICY} from './new-company-policy';
import {PRIVATE_PASSENGER_DEMAND_REVISION} from '../src/rail/guest/private-passenger-gravity';
import {isPrivateFarePolicyRevision,type PrivateFarePolicyRevision} from '../src/rail/guest/private-fare-policy';
import {isPrivateTractionRevision,type PrivateTractionRevision} from '../src/rail/guest/private-traction-policy';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { GuestSession } from '../src/rail/guest';
import { initRailwayPwa } from '../src/rail/guest/pwa';
import { hasRailwaySaveRecords } from '../src/rail/persistence';
import { decodeArtManifest } from '../src/rail/catalog/artwork';
import {
  createIndianPlayableScenario, PRIVATE_CREW_REST_REVISION, PRIVATE_SUPPLIER_IMPORT_REVISION, PRIVATE_DYNAMIC_SUPPLIER_REVISION, type PrivateSupplierRevision, PRIVATE_INDUSTRY_REVISION, PRIVATE_SEGMENT_PAYLOAD_REVISION, PRIVATE_MIXED_FREIGHT_REVISION, INDIAN_HUB_CHOICES, INDIAN_STARTER_CHOICES,
  type IndianDifficulty, type IndianHubId, type IndianStarterModelId,
} from '../src/rail/guest/private-indian-scenarios';
import { isPrivateFreightLoadRevision, PRIVATE_SHARED_FREIGHT_LOAD_REVISION, PRIVATE_FREIGHT_COHORT_REVISION, PRIVATE_FREIGHT_RETURN_REVISION,PRIVATE_WAGON_LOADING_REVISION, type PrivateFreightLoadRevision } from '../src/rail/guest/private-freight-load-policy';
import { PrivateArtManifestContext } from '../src/ui/railway/ModelArtwork';
import { CompanySetupScreen, type CompanyDraft, type CompanySetup } from './CompanySetupScreen';
import { SUPPORTED_COUNTRY, startupEntry } from './company-setup-model.mjs';
import { SaveRecoveryScreen } from './SaveRecoveryScreen';
import { StarterSelectionScreen } from './StarterSelectionScreen';
import { isStarter } from './starter-selection-model.mjs';
import { PrivateGameplay } from './PrivateGameplay';
import { decodeStoredMarketPolicy, type PrivateMarketChoice } from './market-start-policy';

import {ACTIVE_COMPANY_PROFILE_KEY, COMPANY_PROFILES, isolatedCompanyChoice, otherCompanyProfile, readCompanyProfile, type CompanyProfile} from './company-build-rules';
interface SavedChoice extends PrivateMarketChoice {
  companyName: string; country?: typeof SUPPORTED_COUNTRY; difficulty: IndianDifficulty; baseStationId: IndianHubId;
  starterModelId: IndianStarterModelId; seed: number; playableNetworkRevision?:PlayableNetworkRevision; economyStart?: 'starter-v2'; freightLoadRevision?: PrivateFreightLoadRevision; freightCohortRevision?: typeof PRIVATE_FREIGHT_COHORT_REVISION; freightReturnRevision?: typeof PRIVATE_FREIGHT_RETURN_REVISION; tractionRevision?: PrivateTractionRevision; farePolicyRevision?: PrivateFarePolicyRevision;commercialReservationRevision?:typeof PRIVATE_FUTURE_RESERVATION;fairTimetableRevision?:typeof PRIVATE_FAIR_TIMETABLE;feederRevision?:typeof PRIVATE_FEEDER_STORAGE;wagonLoadingRevision?:typeof PRIVATE_WAGON_LOADING_REVISION; supplierImportRevision?:PrivateSupplierRevision;industryRevision?:typeof PRIVATE_INDUSTRY_REVISION; segmentPayloadRevision?:typeof PRIVATE_SEGMENT_PAYLOAD_REVISION; mixedFreightRevision?:typeof PRIVATE_MIXED_FREIGHT_REVISION; passengerRefundRevision?: typeof LOCKED_PAID_REFUNDS; crewRestRevision?: typeof PRIVATE_CREW_REST_REVISION; loadWearRevision?: typeof BOOKING_LOAD_WEAR; longSaveRevision?:typeof PRIVATE_LONG_SAVE; paidMissionsRevision?:typeof PRIVATE_PAID_MISSIONS; fleetProgressRevision?:typeof PRIVATE_FLEET_PROGRESS; capexIndexRevision?:typeof PRIVATE_CAPEX_INDEX; dividendRevision?:typeof DIVIDEND_POLICY; stockValuationRevision?:typeof PRIVATE_MARKET_VALUATION; ipoRevision?: typeof PRIVATE_GAME_IPO.policyId; saleValuationRevision?: typeof SALE_DATE_VALUATION; wearLinerRevision?: typeof PRIVATE_WEAR_LINER.id; passengerDemandRevision?: typeof PRIVATE_PASSENGER_DEMAND_REVISION;
}
type StartupStage = 'session' | 'save-check';
interface PrivateStartupProps {
  onStage: (stage: StartupStage) => void; onReady: () => void; onError: (error: unknown) => void;
}
type View = Awaited<ReturnType<GuestSession['store']['open']>>;
type Scenario = Awaited<ReturnType<typeof createIndianPlayableScenario>>;
type Entry = { mode: 'create' } | { mode: 'game'; scenario: Scenario; view: View; choice: SavedChoice } | { mode: 'recovery'; session: GuestSession | null; message: string };

function loadChoice(slot:CompanyProfile): SavedChoice | null {
  try {
    const raw = localStorage.getItem(COMPANY_PROFILES[slot].choiceKey);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<SavedChoice>;
    const marketChoice=decodeStoredMarketPolicy(p.marketPolicy);
    if(typeof p.companyName !== 'string' || !p.companyName.trim() || p.companyName.length>40 ||
      (p.country!==undefined && p.country!==SUPPORTED_COUNTRY) ||
      (p.difficulty!=='easy' && p.difficulty!=='realism') ||
      !INDIAN_HUB_CHOICES.some(h=>h.id===p.baseStationId) ||
      !INDIAN_STARTER_CHOICES.some(s=>s.modelId===p.starterModelId) ||
      (p.seed!==undefined && !Number.isSafeInteger(p.seed)) ||
      (p.playableNetworkRevision!==undefined && !isPlayableNetworkRevision(p.playableNetworkRevision)) ||
      (p.economyStart!==undefined && p.economyStart!=='starter-v2') ||
      (p.freightLoadRevision!==undefined && !isPrivateFreightLoadRevision(p.freightLoadRevision)) ||
      (p.longSaveRevision!==undefined && p.longSaveRevision!==PRIVATE_LONG_SAVE) ||
      (p.paidMissionsRevision!==undefined && p.paidMissionsRevision!==PRIVATE_PAID_MISSIONS) ||
      (p.fleetProgressRevision!==undefined && p.fleetProgressRevision!==PRIVATE_FLEET_PROGRESS) ||
      (p.capexIndexRevision!==undefined && p.capexIndexRevision!==PRIVATE_CAPEX_INDEX) ||
      (p.dividendRevision!==undefined && p.dividendRevision!==DIVIDEND_POLICY) ||
      (p.stockValuationRevision!==undefined && p.stockValuationRevision!==PRIVATE_MARKET_VALUATION) ||
      (p.ipoRevision!==undefined && p.ipoRevision!==PRIVATE_GAME_IPO.policyId) ||
      (p.saleValuationRevision!==undefined && p.saleValuationRevision!==SALE_DATE_VALUATION) ||
      (p.wearLinerRevision!==undefined && p.wearLinerRevision!==PRIVATE_WEAR_LINER.id) ||
      (p.loadWearRevision!==undefined && p.loadWearRevision!==BOOKING_LOAD_WEAR) ||
      (p.crewRestRevision!==undefined && p.crewRestRevision!==PRIVATE_CREW_REST_REVISION) ||
      (p.passengerRefundRevision!==undefined && p.passengerRefundRevision!==LOCKED_PAID_REFUNDS) ||
      (p.mixedFreightRevision!==undefined && p.mixedFreightRevision!==PRIVATE_MIXED_FREIGHT_REVISION) ||
      (p.segmentPayloadRevision!==undefined && p.segmentPayloadRevision!==PRIVATE_SEGMENT_PAYLOAD_REVISION) ||
      (p.industryRevision!==undefined && p.industryRevision!==PRIVATE_INDUSTRY_REVISION) ||
      (p.supplierImportRevision!==undefined && p.supplierImportRevision!==PRIVATE_SUPPLIER_IMPORT_REVISION&&p.supplierImportRevision!==PRIVATE_DYNAMIC_SUPPLIER_REVISION) ||
      (p.wagonLoadingRevision!==undefined && p.wagonLoadingRevision!==PRIVATE_WAGON_LOADING_REVISION) ||
      (p.feederRevision!==undefined && p.feederRevision!==PRIVATE_FEEDER_STORAGE) ||
      (p.fairTimetableRevision!==undefined && p.fairTimetableRevision!==PRIVATE_FAIR_TIMETABLE) ||
      (p.commercialReservationRevision!==undefined && p.commercialReservationRevision!==PRIVATE_FUTURE_RESERVATION) ||
      (p.farePolicyRevision!==undefined && !isPrivateFarePolicyRevision(p.farePolicyRevision)) ||
      (p.passengerDemandRevision!==undefined && p.passengerDemandRevision!==PRIVATE_PASSENGER_DEMAND_REVISION) ||
      (p.tractionRevision!==undefined && !isPrivateTractionRevision(p.tractionRevision)) ||
      (p.freightCohortRevision!==undefined && p.freightCohortRevision!==PRIVATE_FREIGHT_COHORT_REVISION) ||
      (p.freightReturnRevision!==undefined && (p.freightReturnRevision!==PRIVATE_FREIGHT_RETURN_REVISION ||
        p.freightLoadRevision!==PRIVATE_SHARED_FREIGHT_LOAD_REVISION || p.freightCohortRevision!==PRIVATE_FREIGHT_COHORT_REVISION))) return null;
    return {...marketChoice,companyName:p.companyName,country:SUPPORTED_COUNTRY,difficulty:p.difficulty,baseStationId:p.baseStationId!,starterModelId:p.starterModelId!,seed:p.seed??20261130,playableNetworkRevision:p.playableNetworkRevision,economyStart:p.economyStart,freightLoadRevision:p.freightLoadRevision,freightCohortRevision:p.freightCohortRevision,freightReturnRevision:p.freightReturnRevision,tractionRevision:p.tractionRevision,farePolicyRevision:p.farePolicyRevision,commercialReservationRevision:p.commercialReservationRevision,fairTimetableRevision:p.fairTimetableRevision,feederRevision:p.feederRevision,wagonLoadingRevision:p.wagonLoadingRevision,supplierImportRevision:p.supplierImportRevision,industryRevision:p.industryRevision,segmentPayloadRevision:p.segmentPayloadRevision,mixedFreightRevision:p.mixedFreightRevision,passengerRefundRevision:p.passengerRefundRevision,crewRestRevision:p.crewRestRevision,loadWearRevision:p.loadWearRevision,wearLinerRevision:p.wearLinerRevision,saleValuationRevision:p.saleValuationRevision,ipoRevision:p.ipoRevision,stockValuationRevision:p.stockValuationRevision,dividendRevision:p.dividendRevision,capexIndexRevision:p.capexIndexRevision,fleetProgressRevision:p.fleetProgressRevision,paidMissionsRevision:p.paidMissionsRevision,longSaveRevision:p.longSaveRevision,passengerDemandRevision:p.passengerDemandRevision};
  } catch { return null; }
}
const build = (choice: SavedChoice,slot:CompanyProfile) => createIndianPlayableScenario(choice,{privatePlayDatabaseName:COMPANY_PROFILES[slot].database,allowPrivateMap:true});

function PrivatePlayApp({onStage,onReady,onError}: PrivateStartupProps) {
  const [slot]=useState<CompanyProfile>(()=>{try{return readCompanyProfile(localStorage.getItem(ACTIVE_COMPANY_PROFILE_KEY));}catch{return 'original';}});
  const {database:DB_NAME,choiceKey:CHOICE_KEY}=COMPANY_PROFILES[slot];
  const [entry,setEntry]=useState<Entry|null>(null);
  const [draft,setDraft]=useState<CompanyDraft>({companyName:'',country:'',baseStationId:'',difficulty:''});
  const [setup,setSetup]=useState<CompanySetup|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [artManifest,setArtManifest]=useState<unknown>(null);
  const sessionRef=useRef<GuestSession|null>(null);
  const createLock=useRef(false);
  const startupFinished=useRef(false);
  const [mapReady,setMapReady]=useState(false);
  const [loggedOut,setLoggedOut]=useState(false);
  const [recoveryOpen,setRecoveryOpen]=useState<false|'menu'|'required'>(false);

  useEffect(()=>{
    let live=true;
    void initRailwayPwa(()=>{}).catch(e=>{if(live)setError(String(e));});
    void fetch('./private-art-manifest.json')
      .then(r=>{if(!r.ok)throw Error('Private art manifest unavailable');return r.json();})
      .then(m=>{const checked=decodeArtManifest(m);if(live)setArtManifest(checked);})
      .catch(e=>{if(live)onError(e);});
    return()=>{live=false;};
  },[onError]);

  useEffect(()=>{
    let live=true;
    void(async()=>{
      const saved=loadChoice(slot);
      const sc=saved?await build(saved,slot):null;
      if(!live){sc?.session.close();return;}
      sessionRef.current=sc?.session??null;
      onStage('session');
      const presence=sc?await sc.session.store.presence():'absent';
      const hasOtherRecords=presence==='absent'&&await hasRailwaySaveRecords(DB_NAME);
      if(!live)return;
      const mode=startupEntry(hasOtherRecords?'incomplete':presence,saved);
      if(mode==='resume'&&sc&&saved){
        try {
          const view=await sc.session.resume();
          if(!live)return;
          setEntry({mode:'game',scenario:sc,view,choice:saved});
        } catch {
          if(!live)return;
          setEntry({mode:'recovery',session:sc.session,message:'Railway CEO could not open this local save.'});
        }
      }else if(mode==='create'&&slot==='original'){
        sc?.session.close();sessionRef.current=null;
        setEntry({mode:'create'});
      }else if(!sc||hasOtherRecords){
        sc?.session.close();sessionRef.current=null;
        setEntry({mode:'recovery',session:null,message:'The local save needs its original company configuration. No replacement company will be created.'});
      }else{
        setEntry({mode:'recovery',session:sc.session,message:'The local save is incomplete or could not be opened.'});
      }
      onStage('save-check');
    })().catch(e=>{if(live)onError(e);});
    return()=>{live=false;sessionRef.current?.close();sessionRef.current=null;};
  },[onStage,onError,slot,DB_NAME]);

  useEffect(()=>{
    if(!entry||!artManifest||startupFinished.current||(entry.mode==='game'&&!entry.view.recoveryRequired&&!recoveryOpen&&!mapReady))return;
    let live=true;
    void(async()=>{
      const emblem=document.querySelector<HTMLImageElement>('#root .rc-create-brand img');
      if(emblem)await emblem.decode();
      if(!live)return;
      startupFinished.current=true;onReady();
    })().catch(e=>{if(live)onError(e);});
    return()=>{live=false;};
  },[entry,artManifest,mapReady,recoveryOpen,onReady,onError]);

  async function createCompany(starter: IndianStarterModelId){
    if(slot!=='original'||!setup||!isStarter(starter)||createLock.current)return;
    createLock.current=true;setBusy(true);setError('');
    const initialize=async()=>{
      let sc:Scenario|undefined;
      let choiceWritten=false;
      let oldRaw:string|null=null;
      try {
        const choice:SavedChoice={...NEW_PRIVATE_COMPANY_POLICY,...setup,starterModelId:starter,seed:20261130};
        sc=await build(choice,slot);
        if(await hasRailwaySaveRecords(DB_NAME))throw Error('A local save already exists. Reopen the game to resume it.');
        // Keep the configuration available before durable initialization, as required by legacy saves.
        oldRaw=localStorage.getItem(CHOICE_KEY);
        localStorage.setItem(CHOICE_KEY,JSON.stringify(choice));choiceWritten=true;
        const view=await sc.session.startGuest();
        sessionRef.current=sc.session;
        setEntry({mode:'game',scenario:sc,view,choice});
      }catch(e){
        // Do not overwrite configuration if initialization may have committed.
        if(sc&&choiceWritten){
          try {
            if(!(await hasRailwaySaveRecords(DB_NAME))){
              if(oldRaw===null)localStorage.removeItem(CHOICE_KEY);else localStorage.setItem(CHOICE_KEY,oldRaw);
            }
          }catch{/* retain recovery configuration */}
        }
        sc?.session.close();
        setError(e instanceof Error?e.message:String(e));
      }
    };
    try {
      // Prevent two tabs launching different companies against this single-player save.
      if(navigator.locks)await navigator.locks.request(DB_NAME,initialize);
      else await initialize();
    } catch (e) {
      setError(e instanceof Error?e.message:String(e));
    } finally { createLock.current=false;setBusy(false); }
  }


  function switchProfile(){
    const next=otherCompanyProfile(slot);
    if(!loadChoice(next))throw Error('The other company does not have a readable saved configuration.');
    localStorage.setItem(ACTIVE_COMPANY_PROFILE_KEY,next);
    location.reload();
  }
  function switchFromRecovery(){
    try{switchProfile();}catch(e){setError(e instanceof Error?e.message:String(e));}
  }
  async function createIsolated(name:string){
    if(slot!=='original'||entry?.mode!=='game')throw Error('Open the original company before creating a separate one.');
    // Refuse creation when cross-tab exclusion is unavailable. Switching and
    // reading profiles do not require this lock or touch the company data.
    if(!navigator.locks)throw Error('Separate company creation is not available in this browser.');
    const target=COMPANY_PROFILES['current-rules'];
    const choice:SavedChoice=isolatedCompanyChoice(entry.choice,name);
    await navigator.locks.request(target.database,async()=>{
      if(localStorage.getItem(target.choiceKey)!==null||await hasRailwaySaveRecords(target.database))
        throw Error('A separate save or recovery configuration already exists. It was not overwritten.');
      let scenario:Scenario|undefined;
      let written=false;
      try{
        scenario=await build(choice,'current-rules');
        localStorage.setItem(target.choiceKey,JSON.stringify(choice));written=true;
        const view=await scenario.session.startGuest();
        if(view.recoveryRequired)throw Error('The separate company needs recovery. The original remains unchanged.');
        localStorage.setItem(ACTIVE_COMPANY_PROFILE_KEY,'current-rules');
      }catch(e){
        if(written){
          try{if(!(await hasRailwaySaveRecords(target.database)))localStorage.removeItem(target.choiceKey);}
          catch{/* Keep the separate recovery recipe when the commit is uncertain. */}
        }
        throw e;
      }finally{scenario?.session.close();}
    });
    location.reload();
  }
  const hasAlternateProfile=Boolean(loadChoice(otherCompanyProfile(slot)));

  return <PrivateArtManifestContext.Provider value={artManifest}>
    {entry?.mode==='create'&&!setup&&<CompanySetupScreen draft={draft} onChange={setDraft} onNext={value=>{setSetup(value);setError('');}}/>}
    {entry?.mode==='create'&&setup&&<StarterSelectionScreen busy={busy} error={error} onBack={()=>{setSetup(null);setError('');}} onSelect={id=>void createCompany(id)}/>}
    {entry?.mode==='game'&&!entry.view.recoveryRequired&&!recoveryOpen&&!loggedOut&&<PrivateGameplay session={entry.scenario.session} companyName={entry.choice.companyName} baseStationId={entry.choice.baseStationId} companyRules={{choice:entry.choice,configurationSha256:entry.scenario.session.configurationSha256,slot,hasAlternateProfile,canCreateIsolated:slot==='original'&&!hasAlternateProfile&&Boolean(navigator.locks),onCreateIsolated:createIsolated,onSwitchProfile:switchProfile}} onReady={()=>setMapReady(true)} onError={onError} onLogout={()=>setLoggedOut(true)} onRecovery={required=>setRecoveryOpen(required ? 'required' : 'menu')}/>}
    {entry?.mode==='game'&&loggedOut&&<main className="rc-create" aria-label="Logged out"><section className="rc-recovery"><h1>Railway CEO</h1><p>Your local company is saved on this device.</p><button type="button" onClick={()=>setLoggedOut(false)}>Resume saved company</button></section></main>}
    {entry?.mode==='recovery'&&<SaveRecoveryScreen session={entry.session} needsRecovery message={entry.message} onSwitchSavedCompany={hasAlternateProfile?switchFromRecovery:undefined} switchError={error} onReturn={()=>location.reload()}/>}
    {entry?.mode==='game'&&(entry.view.recoveryRequired||recoveryOpen)&&<SaveRecoveryScreen session={entry.scenario.session} needsRecovery={entry.view.recoveryRequired||recoveryOpen==='required'} onSwitchSavedCompany={hasAlternateProfile?switchFromRecovery:undefined} switchError={error} onReturn={()=>{if(entry.view.recoveryRequired||recoveryOpen==='required')location.reload();else setRecoveryOpen(false);}}/>}
  </PrivateArtManifestContext.Provider>;
}

export function mountPrivatePlay(onStage:PrivateStartupProps['onStage'],onReady:PrivateStartupProps['onReady'],onError:PrivateStartupProps['onError']){
  createRoot(document.getElementById('root')!,{onUncaughtError(error,info){console.error(error,info);onError(error);}}).render(<PrivatePlayApp onStage={onStage} onReady={onReady} onError={onError}/>);
}
