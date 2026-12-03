import {money} from '../src/ui/railway/FinanceStatements';
import {useEffect,useState} from 'react';
import {CirclePlus,CornerDownRight,Flame,LineChart} from 'lucide-react';
import {GameOverlay,OverlayBand,OverlayTabs} from './GameOverlay';
import './gameplay-menus.css';

const settingsTabs=[{id:'board',label:'Board'},{id:'faq',label:'FAQ'},{id:'settings',label:'Settings'}] as const;
const financeTabs=[{id:'marketing',label:'Marketing'},{id:'stock',label:'Stock Exchange'},{id:'finance',label:'Finance'}] as const;
const board=[
 ['Game help','Start with your locomotive, choose a supported destination and review the route before you depart.'],
 ['General discussion','This private build is offline. There is no public discussion board or topic counter.'],
 ['Game guides','Use the fleet tabs to track departures, arrivals, storage and pending moves. Use Fuel or Spot to replenish energy.'],
] as const;
const faq=[
 ['Why can’t I select every station?','Only compatible, configured routes within the locomotive’s range can be dispatched.'],
 ['What is Spot Market?','It uses the simulation’s stored electricity prices and company inventory.'],
 ['Will logging out delete my railway?','No. The local company stays on this device and can be resumed from the welcome screen.'],
] as const;
const campaigns=['General reputation campaign','Fare dodger campaign','Lobbying'];

export function SettingsOverlay({batterySaver,onBatterySaver,onLogout,onRecovery,onClose}:{batterySaver:boolean;onBatterySaver:(value:boolean)=>void;onLogout:()=>void;onRecovery:()=>void;onClose:()=>void}){
 const [tab,setTab]=useState<typeof settingsTabs[number]['id']>('settings');
 const [confirm,setConfirm]=useState(false);
 return <GameOverlay title={settingsTabs.find(i=>i.id===tab)!.label.toUpperCase()} onClose={onClose} tabs={<OverlayTabs items={settingsTabs} selected={tab} onSelect={id=>{setTab(id);setConfirm(false);}} label="Help and settings tabs"/>}>
   {tab!=='settings'?<>
    <div className="rc-menu-description" key={tab}>{(tab==='board'?board:faq).map(([title,body])=><details key={title}><summary>{title}</summary><p>{body}</p></details>)}</div>
    {tab==='board'&&<div className="rc-menu-promos" aria-label="More from the creator"><a href="https://fincopilot.app/" target="_blank" rel="noopener noreferrer"><LineChart aria-hidden="true"/><strong>FinCoPilot</strong><small>Personal finance</small></a><article><Flame aria-hidden="true"/><strong>Dragon Arena</strong><small>Arena game</small></article></div>}
   </>:<>
    <OverlayBand>Game settings</OverlayBand>
    <div className="rc-menu-settings"><label htmlFor="rc-game-language">Select language</label><select id="rc-game-language" defaultValue="en"><option value="en">English (Default)</option></select>
     <label htmlFor="rc-game-battery">Battery saving mode</label><small>Reduces map animation without changing simulation time</small>
     <button id="rc-game-battery" className="rc-menu-switch" type="button" role="switch" aria-checked={batterySaver} aria-label="Battery saving mode" onClick={()=>onBatterySaver(!batterySaver)}><span/></button>
    </div>
    <OverlayBand>Account settings</OverlayBand>
    <div className="rc-menu-account">{confirm?<div className="rc-menu-confirm"><strong>Log out of this session?</strong><p>Your company and local save will stay on this device.</p><div><button className="rc-menu-button" type="button" onClick={onLogout}>Confirm logout</button><button className="rc-menu-button rc-menu-subtle" type="button" onClick={()=>setConfirm(false)}>Cancel</button></div></div>:<><button className="rc-menu-button" type="button" onClick={()=>setConfirm(true)}>Logout</button><button className="rc-menu-button rc-menu-subtle" type="button" onClick={onRecovery}>Save & recovery</button></>}</div>
   </>}
 </GameOverlay>;
}

type FinanceStore=import('../src/rail/guest').GuestSession['store'];
type FinanceData=Awaited<ReturnType<FinanceStore['financeView']>>;
export function FinancePreview({onClose,store,revision}:{onClose:()=>void;store:FinanceStore;revision:number}){
 const [data,setData]=useState<FinanceData>(),[error,setError]=useState('');
 const row=(label:string,value:string)=><div className="rc-fin-preview-data" key={label}><span>{label}</span><strong>{value}</strong></div>;
 const [tab,setTab]=useState<typeof financeTabs[number]['id']>('marketing');
 useEffect(()=>{
   if(tab!=='finance')return;
   let active=true;
   void store.financeView().then(next=>{
     if(!active)return;
     if(next.view.recoveryRequired){setData(undefined);setError('Recover your saved company to view its accounts.');return;}
     setError('');setData(next);
   }).catch(()=>{if(active){setData(undefined);setError('Could not read the saved accounts. Reopen Finance to try again.');}});
   return()=>{active=false;};
 },[store,revision,tab]);
 const f=data?.finance;
 return <GameOverlay title={financeTabs.find(i=>i.id===tab)!.label.toUpperCase()} onClose={onClose} tabs={<OverlayTabs items={financeTabs} selected={tab} onSelect={setTab} label="Finance tabs"/>}>
  <section key={tab} className="rc-fin-preview">
   {tab==='marketing'?<>
    <div className="rc-fin-reputation"><div>GLOBAL REPUTATION <strong aria-hidden="true">☆☆☆☆☆</strong></div><b aria-label="Reputation not measured">—</b></div>
    <OverlayBand>Campaigns</OverlayBand>
    {campaigns.map(c=><details className="rc-fin-row" key={c}><summary><CirclePlus aria-hidden="true" size={16}/>{c}<CornerDownRight aria-hidden="true" size={16}/></summary><p>Preview only. Starting a campaign is not enabled in this build.</p></details>)}
   </>:tab==='stock'?<>
    <OverlayBand>Stock exchange</OverlayBand>
    <div className="rc-fin-preview-data"><span>Market status</span><strong>Preview only</strong></div>
    <OverlayBand>Trading</OverlayBand><p>Share prices, listings and trades are not enabled here.</p>
   </>:<>
    <OverlayBand>Company finance</OverlayBand>
    {error?<p role="alert">{error}</p>:!f?<p role="status">Reading saved accounts…</p>:<>
      <p>Saved accounts · simulation second {f.simTimeS.toLocaleString('en-IN')}</p>
      {row('Book cash',money(f.accounting.balanceSheet.cashMinor))}
      {row('Reserved for trips',money(f.accounting.liquidityView.reservedCashMinor))}
      {row('Available cash',money(f.accounting.liquidityView.availableCashMinor))}
      {row('Company status',f.governance.stage.replaceAll('_',' '))}
      <OverlayBand>Balance sheet</OverlayBand>
      {row('Total assets',money(f.accounting.balanceSheet.totalAssetsMinor))}
      {row('Liabilities',money(f.accounting.balanceSheet.totalLiabilitiesMinor))}
      {row('Equity',money(f.accounting.balanceSheet.equityMinor))}
      <OverlayBand>Profit and loss · latest 7 simulation days or less</OverlayBand>
      {f.period?<>{row('Revenue',money(f.period.revenueMinor))}
      {row('Operating costs',money(f.period.operatingCostsMinor))}
      {row('Net result',money(f.period.accountingProfitMinor))}
      {row('Net cash movement',money(f.period.cashFlowNetMinor))}
      <p>Simulation seconds {f.period.startSimS.toLocaleString('en-IN')} to before {f.period.endSimS.toLocaleString('en-IN')}. Current-second postings appear once the clock advances.</p></>:<p>No completed reporting interval yet.</p>}
    </>}
    <OverlayBand>Banking</OverlayBand><p>Borrowing and repayment are not enabled in this preview.</p>
   </>}
   <div className="rc-fin-footer">{tab==='finance'?'SAVED ACCOUNTS · READ ONLY':'SCREEN PREVIEW · NO TRANSACTIONS'}</div>
  </section>
 </GameOverlay>;
}
