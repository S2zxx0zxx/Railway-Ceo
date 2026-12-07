import type {RailGraph} from '../src/rail/graph';
import {mapRoutePath,projectMapCoord,type JourneyCall} from './journey-map-model';

export function JourneyMapOverlay({graph,edges,calls,zoom,showLabels,active,color,id,previewDistance}:{
 graph:RailGraph;edges:readonly string[];calls:readonly JourneyCall[];zoom:number;showLabels:boolean;active:boolean;color:string;id:string;previewDistance?:number;
}){
 const px=1/zoom,route=mapRoutePath(graph,edges);
 const boxes:number[][]=[],paint=new Set<number>();
 // Termini and the next/occupied stop win collisions. Intermediate names
 // appear at local zoom; no detached labels anchored to a different town.
 const priority=(c:JourneyCall)=>c.state==='at'||c.state==='next'?0:c.kind!=='stop'?1:c.state==='passed'?3:2;
 const order=calls.map((call,i)=>({call,i})).sort((a,b)=>priority(a.call)-priority(b.call)||a.i-b.i);
 if(showLabels)for(const {call,i} of order){
  if(call.kind==='stop'&&priority(call)>0&&zoom<.85)continue;
  const [x,y]=projectMapCoord(call.coordinate),left=x*zoom+10,top=y*zoom-13;
  const right=left+Math.min(147,Math.max(30,call.name.length*5.6)),bottom=top+18;
  if(boxes.some(b=>left<b[2]&&right>b[0]&&top<b[3]&&bottom>b[1]))continue;
  boxes.push([left,top,right,bottom]);paint.add(i);
 }
 return <g pointerEvents="none" data-journey-layer={active?'active':'preview'} aria-hidden="true">
  <path d={route} stroke="#fff" strokeOpacity={.92} strokeWidth={6*px} fill="none" strokeLinecap="round" strokeLinejoin="round"/>
  <path data-journey-id={id} data-selected-route={active?undefined:id} data-route-distance-m={previewDistance} d={route} stroke={color} strokeWidth={3.4*px} fill="none" strokeLinecap="round" strokeLinejoin="round"/>
  {calls.map((call,i)=>{
   const [x,y]=projectMapCoord(call.coordinate);
   const focus=call.state==='next'||call.state==='at',endpoint=call.kind!=='stop';
   const ink=focus?'#9b6407':call.kind==='origin'?'#145e47':call.kind==='destination'?'#9a3242':color;
   return <g data-journey-stop={call.id} data-stop-state={call.state}
    data-destination-station={!active&&call.kind==='destination'?call.id:undefined}
    data-distance-m={!active&&call.kind==='destination'?previewDistance:undefined} key={call.id+':'+i}>
    <circle cx={x} cy={y} r={(endpoint?5.7:focus?5.2:3.5)*px} stroke={ink} strokeWidth={1.8*px}
      fill={call.state==='at'?'#ffdd8e':call.state==='passed'?'#dfebec':'#fff'}/>
    {paint.has(i)&&<text data-journey-label x={x+9*px} y={y+3*px} fontSize={11*px} fontWeight={focus?650:450}
     fill="#243047" stroke="white" strokeWidth={2.8*px} strokeLinejoin="round" paintOrder="stroke">{call.name}</text>}
   </g>;
  })}
 </g>;
}
