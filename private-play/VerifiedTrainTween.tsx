import {useLayoutEffect,useRef} from 'react';
import type {RailGraph} from '../src/rail/graph';
import type {Management} from '../src/rail/map/projection';
import {projectMapCoord,verifiedTweenPoints,type JourneyMotion} from './journey-map-model';

type Route=Management['trips'][number]['receipt']['quote']['routeSnapshot'];
export function VerifiedTrainTween({motion,graph,route}:{motion:JourneyMotion|null|undefined;graph:RailGraph;route?:Route}){
 const previous=useRef<JourneyMotion|undefined>(undefined);
 const animation=useRef<SVGAnimateTransformElement>(null);
 const before=previous.current;
 const values=(()=>{
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return '';
  const points=verifiedTweenPoints(graph,before,motion??undefined,route);
  if(points.length<2)return '';
  const [x,y]=projectMapCoord(points.at(-1)!);
  return points.map(p=>{const [a,b]=projectMapCoord(p);return (a-x).toFixed(5)+' '+(b-y).toFixed(5);}).join(';');
 })();
 useLayoutEffect(()=>{previous.current=motion??undefined;if(values)animation.current?.beginElement();},[motion,values]);
 return values?<animateTransform ref={animation} attributeName="transform" type="translate" additive="sum" begin="indefinite" dur="550ms" calcMode="paced" fill="remove" values={values}/>:null;
}
