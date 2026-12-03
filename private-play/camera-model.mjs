// Projected geographic units: x=(longitude−80)*100, y=(24−latitude)*100.
// The rectangular framing extent is not a claim about political boundaries.
export const INDIA_FRAME=Object.freeze({x:-1350,y:-1400,width:3250,height:3200});
export const MIN_ZOOM=.08;
export const MAX_ZOOM=8;
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const valid=(n)=>Number.isFinite(n)&&n>0;
const finite=(n,fallback=0)=>Number.isFinite(n)?n:fallback;
function normalizedCamera(camera){
 return {x:finite(camera.x),y:finite(camera.y),zoom:clamp(valid(camera.zoom)?camera.zoom:1,MIN_ZOOM,MAX_ZOOM)};
}
export function zoomAround(camera,factor,anchor,viewport){
 const v=normalizedCamera(camera);
 if(!valid(factor))return v;
 const zoom=clamp(v.zoom*factor,MIN_ZOOM,MAX_ZOOM);
 if(zoom===v.zoom)return v;
 const dx=finite(anchor.x)-finite(viewport.w)/2;
 const dy=finite(anchor.y)-finite(viewport.h)/2;
 return {x:v.x+dx/v.zoom-dx/zoom,y:v.y+dy/v.zoom-dy/zoom,zoom};
}
/** Pointer delta in local viewport pixels; dragging map right reveals the area west of its centre. */
export function panCamera(camera,dx,dy){
 const v=normalizedCamera(camera);
 return {...v,x:v.x-finite(dx)/v.zoom,y:v.y-finite(dy)/v.zoom};
}
export function fitBounds(bounds,viewport,padding={}){
 if(![bounds.x,bounds.y,bounds.width,bounds.height].every(Number.isFinite) || bounds.width<0 || bounds.height<0)
   throw new RangeError('Invalid camera extent');
 if(!valid(viewport.w)||!valid(viewport.h))throw new RangeError('Invalid camera viewport');
 const horizontal=(value)=>clamp(finite(value),0,viewport.w/3);
 const vertical=(value)=>clamp(finite(value),0,viewport.h/3);
 const left=horizontal(padding.left),right=horizontal(padding.right);
 const top=vertical(padding.top),bottom=vertical(padding.bottom);
 const zoom=clamp(Math.min((viewport.w-left-right)/Math.max(1,bounds.width),(viewport.h-top-bottom)/Math.max(1,bounds.height)),MIN_ZOOM,MAX_ZOOM);
 return {
  x:bounds.x+bounds.width/2+(right-left)/(2*zoom),
  y:bounds.y+bounds.height/2+(bottom-top)/(2*zoom),
  zoom,
 };
}
export function frameIndia(viewport){
 // Keep the physical frame clear of the top HUD, bottom tools and right-hand action rail.
 return fitBounds(INDIA_FRAME,viewport,{top:Math.min(124,viewport.h*.17),bottom:58,left:10,right:Math.min(52,viewport.w*.12)});
}
