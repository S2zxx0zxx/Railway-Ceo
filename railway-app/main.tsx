import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {RailwayGuestShell} from '../src/ui/railway/GuestShell';
import {initRailwayPwa} from '../src/rail/guest/pwa';
import {loadBundledGuest} from '../src/rail/guest/release';
import {Capacitor} from '@capacitor/core';
import {App} from '@capacitor/app';
import {assertGuestOrigin,SECURITY_POLICY} from '../src/rail/compliance/security';
import index from '../src/rail/guest/release-index.json';
const read=async(hash:string)=>{const response=await fetch(new URL('./railway-scenarios/'+hash+'.json',document.baseURI),{redirect:'error',credentials:'same-origin'});if(!response.ok)throw Error('Approved scenario unavailable');const text=await response.text();if(text.length>64000000)throw Error('Scenario exceeds bound');return JSON.parse(text);};
function Entry(){const [state,setState]=useState({offlineReady:false,updateReady:false}),[error,setError]=useState(''),[loaded,setLoaded]=useState<Awaited<ReturnType<typeof loadBundledGuest>>>(),[loading,setLoading]=useState(true);
 useEffect(()=>{let live=true;let current:Awaited<ReturnType<typeof loadBundledGuest>>;void (async()=>{if(index.scenarioSha256!==null){const native=Capacitor.isNativePlatform();const appId=native?(await App.getInfo()).id:undefined;assertGuestOrigin(SECURITY_POLICY,location.origin,native,appId);if(!isSecureContext||window.top!==window.self)throw Error('C42 secure top-level context required');}return loadBundledGuest(index,read);})().then(v=>{current=v;if(live)setLoaded(v);else v?.session.close();},e=>{if(live)setError(String(e));}).finally(()=>{if(live)setLoading(false);});void initRailwayPwa(s=>{if(live)setState(s);}).catch(e=>{if(live)setError(String(e));});return()=>{live=false;current?.session.close();};},[]);
 return <>{error&&<p role="alert">{error}</p>}{loading?<main className="rf"><p role="status">Validating installed railway scenario…</p></main>:<RailwayGuestShell session={loaded?.session} approvedInfo={loaded?.info} {...state}/>}</>;}
createRoot(document.getElementById('root')!).render(<Entry/>);
