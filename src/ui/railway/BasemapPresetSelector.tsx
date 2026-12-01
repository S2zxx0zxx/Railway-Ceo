import {useState} from 'react';
import type {BasemapPreset,BasemapSwitchMetrics} from '../../rail/map/basemap-presets';
import type {RailwayMapRenderer} from '../../rail/map/renderer';

/** Only mount against a live C04 renderer, never the provisional SVG diagram. */
export function BasemapPresetSelector({renderer,onSwitch}:{renderer:RailwayMapRenderer;onSwitch?:(metrics:BasemapSwitchMetrics)=>void}){
 const [preset,setPreset]=useState<BasemapPreset>(renderer.basemapPreset);
 const [error,setError]=useState('');
 const [unavailable,setUnavailable]=useState(false);
 return <fieldset aria-label="Geographic basemap presentation">
  <legend>Basemap presentation</legend>
  <label>Map style <select aria-label="Map style" value={preset} disabled={unavailable||renderer.state!=='READY'} onChange={e=>{
   const next=e.target.value;
   if(next!=='standard'&&next!=='railway-focus')return;
   try{const metrics=renderer.setBasemapPreset(next);setPreset(renderer.basemapPreset);setError('');onSwitch?.(metrics);}
   catch(cause){setError(cause instanceof Error?cause.message:String(cause));setUnavailable(renderer.state!=='READY');}
  }}><option value="standard">Standard</option><option value="railway-focus">Railway Focus</option></select></label>
  {error&&<p role="alert">{error}</p>}
 </fieldset>;
}
