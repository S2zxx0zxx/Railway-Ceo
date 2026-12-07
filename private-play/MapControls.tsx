import {useEffect,useId,useRef,useState} from 'react';
import {Globe2,Layers,Lightbulb,Lock,LocateFixed,MapPin,MapPinned,TrainFront,Waypoints,X,ZoomIn,ZoomOut} from 'lucide-react';
import {MAX_ZOOM,MIN_ZOOM} from './camera-model.mjs';
import './map-controls.css';

type Props={
 zoom:number;
 satelliteReady?:boolean; satelliteActive?:boolean; onChooseSatellite?:(active:boolean)=>void; terrainActive?:boolean; onChooseTerrain?:()=>void;
 onZoom:(factor:number)=>void;
 onFrameIndia:()=>void;
 following?:boolean; onToggleFollow?:()=>void;
 tracksVisible?:boolean;
 onToggleTracks?:()=>void;
 labelsVisible?:boolean;
 onToggleLabels?:()=>void;
 trainsVisible?:boolean;
 onToggleTrains?:()=>void;
 citiesVisible?:boolean; onToggleCities?:()=>void;
 adminVisible?:boolean; adminLayerLabel?:string; onToggleAdmin?:()=>void;
};

export function MapControls({
 zoom,onZoom,onFrameIndia,following,onToggleFollow,satelliteReady,satelliteActive,onChooseSatellite,terrainActive,onChooseTerrain,tracksVisible,onToggleTracks,labelsVisible,onToggleLabels,trainsVisible,onToggleTrains,
 citiesVisible,onToggleCities,adminVisible,adminLayerLabel,onToggleAdmin,
}:Props){
 const [popover,setPopover]=useState<'layers'|'hints'|null>(null);
 const layersId=useId();
 const hintsId=useId();
 const tools=useRef<HTMLDivElement>(null);
 const layersButton=useRef<HTMLButtonElement>(null);
 const hintsButton=useRef<HTMLButtonElement>(null);
 const close=()=>setPopover(null);
 useEffect(()=>{
  if(!popover)return;
  const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!tools.current?.contains(e.target))setPopover(null);};
  const escape=(e:KeyboardEvent)=>{
   if(e.key!=='Escape')return;
   e.stopPropagation();
   setPopover(null);
   (popover==='layers'?layersButton:hintsButton).current?.focus();
  };
  document.addEventListener('pointerdown',outside);
  document.addEventListener('keydown',escape);
  return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
 },[popover]);
 const toggles=[
  {label:'Rail tracks',onToggle:onToggleTracks,visible:tracksVisible,Icon:Waypoints},
  {label:'Train markers',onToggle:onToggleTrains,visible:trainsVisible,Icon:TrainFront},
  {label:'Station labels',onToggle:onToggleLabels,visible:labelsVisible,Icon:MapPin},
  {label:'Cities and towns',onToggle:onToggleCities,visible:citiesVisible,Icon:MapPinned},
  {label:adminLayerLabel??'Capital markers',onToggle:onToggleAdmin,visible:adminVisible,Icon:MapPinned},
 ];
 return <div className="rc-map-controls" ref={tools}>
  {popover==='layers'&&<section className="rc-map-popover" id={layersId} aria-label="Map layers">
   <header><h2>Map layers</h2><button type="button" className="rc-map-popover-close" aria-label="Close map layers" onClick={()=>{close();layersButton.current?.focus();}}><X aria-hidden="true"/></button></header>
   <div className="rc-map-theme-grid" aria-label="Base map themes">
    <button type="button" className="rc-map-theme" aria-pressed={!satelliteActive&&!terrainActive} onClick={()=>{onChooseSatellite?.(false);close();layersButton.current?.focus();}}>
     <span className="rc-map-theme-thumb rc-map-theme-physical" aria-hidden="true"><Globe2/></span>
     <span>Physical map</span>
    </button>
    {satelliteReady?<button type="button" className="rc-map-theme" aria-pressed={satelliteActive} onClick={()=>{onChooseSatellite?.(true);close();layersButton.current?.focus();}}>
     <span className="rc-map-theme-thumb rc-map-theme-satellite" aria-hidden="true"><Globe2/></span>
     <span>Satellite</span>
    </button>:<div className="rc-map-theme rc-map-theme-locked" aria-disabled="true">
     <span className="rc-map-theme-thumb rc-map-theme-satellite" aria-hidden="true"><Lock/></span>
     <span>Satellite</span><small>Not installed</small>
    </div>}
    {satelliteReady&&onChooseTerrain&&<button type="button" className="rc-map-theme" aria-pressed={terrainActive} onClick={()=>{onChooseTerrain();close();layersButton.current?.focus();}}>
     <span className="rc-map-theme-thumb rc-map-theme-terrain" aria-hidden="true"><Globe2/></span>
     <span>Light terrain</span>
    </button>}
   </div>
   <div className="rc-map-overlay-toggles">{toggles.filter(t=>t.onToggle&&t.visible!==undefined).map(({label,onToggle,visible,Icon})=>
    <button className="rc-map-switch" key={label} type="button" role="switch" aria-checked={visible} onClick={onToggle}>
     <Icon aria-hidden="true"/><span>{label}</span><i aria-hidden="true"/>
    </button>)}</div>
  </section>}
  {popover==='hints'&&<section className="rc-map-popover rc-map-hints" id={hintsId} aria-label="Map help">
   <header><h2>Map controls</h2><button type="button" className="rc-map-popover-close" aria-label="Close map help" onClick={()=>{close();hintsButton.current?.focus();}}><X aria-hidden="true"/></button></header>
   <p>Drag to pan, pinch to zoom, or use the buttons below. Fit India frames the region; only installed rail corridors are playable. Light terrain blends the installed imagery with the physical map; it does not show streets.</p>
   {satelliteReady&&<p>Imagery: <a href="https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/" target="_blank" rel="noreferrer">NASA Blue Marble, NASA Earth Observatory</a>. Contains modified Copernicus Sentinel data 2025 (West Bengal).</p>}
  </section>}
  <div className="rc-map-controls-row" role="group" aria-label="Map controls">
   <div><button type="button" ref={layersButton} aria-label="Map layers" aria-controls={popover==='layers'?layersId:undefined} aria-expanded={popover==='layers'} onClick={()=>setPopover(old=>old==='layers'?null:'layers')}><Layers aria-hidden="true"/></button></div>
   <div><button type="button" aria-label="Zoom in" disabled={zoom>=MAX_ZOOM} onClick={()=>onZoom(1.35)}><ZoomIn aria-hidden="true"/></button><button type="button" aria-label="Zoom out" disabled={zoom<=MIN_ZOOM} onClick={()=>onZoom(1/1.35)}><ZoomOut aria-hidden="true"/></button></div>
   {onToggleFollow&&<div><button type="button" aria-pressed={following} aria-label="Follow selected train" onClick={()=>{close();onToggleFollow();}}><LocateFixed aria-hidden="true"/></button></div>}
   <div><button type="button" aria-label="Fit India" onClick={()=>{close();onFrameIndia();}}><Globe2 aria-hidden="true"/></button><button type="button" ref={hintsButton} aria-label="Map help" aria-controls={popover==='hints'?hintsId:undefined} aria-expanded={popover==='hints'} onClick={()=>setPopover(old=>old==='hints'?null:'hints')}><Lightbulb aria-hidden="true"/></button></div>
  </div>
 </div>;
}
