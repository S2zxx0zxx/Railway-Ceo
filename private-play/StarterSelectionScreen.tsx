import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, TrainFront, Zap, Route, Fuel, Users, Gauge, Lightbulb } from 'lucide-react';
import { INDIAN_STARTER_CHOICES, type IndianStarterModelId } from '../src/rail/guest/private-indian-scenarios';
import { FICTIONAL_INDIAN_SPECS } from '../src/rail/catalog/fictional-indian-roster';
import { privateTractionRatings } from '../src/rail/guest/private-traction-policy';
import { STARTER_ORDER, nextStarter } from './starter-selection-model.mjs';
import './starter-selection.css';

const ART = {
  'rc-dp-01': {src:'./branding/starter-diesel.webp',width:720,height:430},
  'rc-ep-01': {src:'./branding/starter-electric.webp',width:720,height:348},
} as const;
const number = (n:number)=>n.toLocaleString('en-IN',{maximumFractionDigits:2});
function Stat({icon,label,children}:{icon:ReactNode;label:string;children:ReactNode}){
  return <div className="rc-loco-stat"><dt>{icon}<span>{label}</span></dt><dd>{children}</dd></div>;
}
export function StarterSelectionScreen({busy,error,onBack,onSelect}:{busy:boolean;error:string;onBack:()=>void;onSelect:(id:IndianStarterModelId)=>void}){
  const [index,setIndex]=useState(0);
  const [artState,setArtState]=useState<Partial<Record<IndianStarterModelId,'ready'|'error'>>>({});
  const id=STARTER_ORDER[index]!;
  const train=INDIAN_STARTER_CHOICES.find(s=>s.modelId===id)!;
  const art=ART[id];
  const spec=FICTIONAL_INDIAN_SPECS.find(s=>s.modelId===id)?.specification;
  if(!spec||!('energyPerKm' in spec)||!('rangeM' in spec))throw Error('Starter catalogue requires a powered train specification');
  const energy=spec.energyPerKm.find(entry=>entry.mode===train.traction);
  const ratings=privateTractionRatings(id,train.traction);
  if(!energy||!ratings)throw Error('Starter catalogue lacks matching traction data');
  const move=(direction:-1|1)=>{if(!busy)setIndex(i=>nextStarter(i,direction));};
  // Preload only the alternate small cutout, not the entire catalogue.
  useEffect(()=>{const image=new Image();image.src=ART[STARTER_ORDER[1]!].src;},[]);
  return <main className="rc-create rc-loco" aria-label="Select locomotive" aria-busy={busy} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1);}}}>
    <div className="rc-create-top"/>
    <section className="rc-loco-body">
      <header className="rc-loco-header"><button type="button" aria-label="Back to company setup" disabled={busy} onClick={onBack}><ArrowLeft aria-hidden="true"/></button><p>Select locomotive</p><h1 aria-live="polite">{train.name.toUpperCase()}</h1></header>
      <div className="rc-loco-view" aria-label={train.name+' preview'}>
        <button type="button" aria-label="Previous locomotive" disabled={busy||index===0} onClick={()=>move(-1)}><ChevronLeft aria-hidden="true"/></button>
        <div className="rc-loco-art">
          {artState[id]==='error'?<p role="alert">Train artwork unavailable. Reopen the game to retry.</p>:<img key={id} src={art.src} width={art.width} height={art.height} alt={train.name+' — '+train.traction+' starter'} decoding="async" onLoad={()=>setArtState(old=>({...old,[id]:'ready'}))} onError={()=>setArtState(old=>({...old,[id]:'error'}))}/>}
        </div>
        <button type="button" aria-label="Next locomotive" disabled={busy||index===STARTER_ORDER.length-1} onClick={()=>move(1)}><ChevronRight aria-hidden="true"/></button>
      </div>
      <dl className="rc-loco-stats" aria-label="Locomotive specifications">
        <Stat icon={<TrainFront/>} label="Max speed">{number(spec.maxSpeedKmh)} kph</Stat>
        <Stat icon={<Zap/>} label="Wheel power limit">{number(ratings.wheelPowerW/1000)} kW</Stat>
        <Stat icon={<Route/>} label="Max range">{number(spec.rangeM/1000)} km</Stat>
        <Stat icon={train.traction==='diesel'?<Fuel/>:<Zap/>} label="Nominal use">{number(Number(energy.quantityPerKm)/1000)} {energy.unit==='mL'?'L/km':'kWh/km'}</Stat>
        <div className="rc-loco-gap" aria-hidden="true"/>
        <Stat icon={<Users/>} label="Max capacity">{number(spec.capacitySeats)}</Stat>
        <Stat icon={<Gauge/>} label="Max tractive effort">{number(ratings.maxTractiveEffortN/1000)} kN</Stat>
        <Stat icon={<Lightbulb/>} label="Traction">{train.traction==='diesel'?'Diesel':'Electric'}</Stat>
      </dl>
      {error&&<p className="rc-loco-error" role="alert">{error}</p>}
      <button className="rc-loco-select" type="button" disabled={busy||artState[id]!=='ready'} onClick={()=>onSelect(id)}>{busy?'Creating company…':'Select locomotive'}</button>
      <p className="rc-loco-free">One free starter · no purchase required</p>
    </section>
  </main>;
}
