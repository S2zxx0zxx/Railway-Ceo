import {useState} from 'react';
import type {BasemapPreset} from '../../rail/map/basemap-presets';
import type {RailwayMapRenderer} from '../../rail/map/renderer';

/** Only mount against a live C04 renderer, never the provisional SVG diagram. */
export function BasemapPresetSelector({renderer}:{renderer:RailwayMapRenderer}){
 const [preset,setPreset]=useState<BasemapPreset>(renderer.basemapPreset);
 const [error,setError]=useState('');
 const [unavailable,setUnavailable]=useState(false);
 return <fieldset aria-label="Geographic basemap presentation">
  <legend>Basemap presentation</legend>
  <label>Map style <select aria-label="Map style" value={preset} disabled={unavailable||renderer.state!=='READY'} onChange={e=>{
   const next=e.target.value;
   if(next!=='standard'&&next!=='railway-focus')return;
   try{renderer.setBasemapPreset(next);setPreset(renderer.basemapPreset);setError('');}
   catch(cause){setError(cause instanceof Error?cause.message:String(cause));setUnavailable(renderer.state!=='READY');}
  }}><option value="standard">Standard</option><option value="railway-focus">Railway Focus</option></select></label>
  {error&&<p role="alert">{error}</p>}
 </fieldset>;
}
