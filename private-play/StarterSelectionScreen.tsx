import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, TrainFront, Zap, Route, Fuel, Users, Calendar, Lightbulb } from 'lucide-react';
import { INDIAN_STARTER_CHOICES, type IndianStarterModelId } from '../src/rail/guest/private-indian-scenarios';
import { FICTIONAL_INDIAN_SPECS } from '../src/rail/catalog/fictional-indian-roster';
import { STARTER_ORDER, STARTER_TARGETS, nextStarter } from './starter-selection-model.mjs';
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
  const [failed,setFailed]=useState<IndianStarterModelId|null>(null);
  const [loaded,setLoaded]=useState<IndianStarterModelId|null>(null);
  const id=STARTER_ORDER[index]!;
  const train=INDIAN_STARTER_CHOICES.find(s=>s.modelId===id)!;
  const target=STARTER_TARGETS[id];
  const art=ART[id];
  const spec=FICTIONAL_INDIAN_SPECS.find(s=>s.modelId===id)?.specification;
  if(!spec||!('energyPerKm' in spec)||!('rangeM' in spec))throw Error('Starter catalogue requires a powered train specification');
  const energy=spec.energyPerKm[0]!;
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
          {failed===id?<p role="alert">Train artwork unavailable. Reopen the game to retry.</p>:<img key={id} src={art.src} width={art.width} height={art.height} alt={train.name+' — '+train.traction+' starter'} decoding="async" onLoad={()=>setLoaded(id)} onError={()=>{setFailed(id);setLoaded(null);}}/>}
        </div>
        <button type="button" aria-label="Next locomotive" disabled={busy||index===STARTER_ORDER.length-1} onClick={()=>move(1)}><ChevronRight aria-hidden="true"/></button>
      </div>
      <p className="rc-loco-target">Planned specifications · simulation calibration pending</p>
      <dl className="rc-loco-stats" aria-label="Planned specifications">
        <Stat icon={<TrainFront/>} label="Max speed">{target.maxSpeedKmh} kph</Stat>
        <Stat icon={<Zap/>} label="Power output">{number(target.power)} {target.powerUnit}</Stat>
        <Stat icon={<Route/>} label="Max range">{number(target.rangeKm)} km</Stat>
        <Stat icon={train.traction==='diesel'?<Fuel/>:<Zap/>} label="Consumption">{target.consumption.toFixed(2)} {target.consumptionUnit}</Stat>
        <div className="rc-loco-gap" aria-hidden="true"/>
        <Stat icon={<Users/>} label="Max capacity">{number(target.capacity)}</Stat>
        <Stat icon={<Calendar/>} label="Constructed">{target.constructed}</Stat>
        <Stat icon={<Lightbulb/>} label="Pantograph">{target.pantograph}</Stat>
      </dl>
      <details className="rc-loco-current"><summary>Current simulation specifications</summary><p>{spec.maxSpeedKmh} kph · {number(spec.rangeM/1000)} km · {number(Number(energy.quantityPerKm)/1000)} {energy.unit==='mL'?'liter/km':'kWh/km'} · {number(spec.capacitySeats)} seats. Power, construction year and pantograph metadata are not authoritative in the current engine.</p></details>
      {error&&<p className="rc-loco-error" role="alert">{error}</p>}
      <button className="rc-loco-select" type="button" disabled={busy||failed===id||loaded!==id} onClick={()=>onSelect(id)}>{busy?'Creating company…':'Select locomotive'}</button>
      <p className="rc-loco-free">One free starter · no purchase required</p>
    </section>
  </main>;
}
