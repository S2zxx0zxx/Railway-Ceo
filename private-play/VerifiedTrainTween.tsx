import {useLayoutEffect,useRef} from 'react';
import type {RailGraph} from '../src/rail/graph';
import {pointAlongEdge} from '../src/rail/map/projection';
import type {Management} from '../src/rail/map/projection';

type Motion = NonNullable<NonNullable<Management['rows'][number]['trip']>['motion']>;
export function VerifiedTrainTween({motion,graph}:{motion:Motion|null|undefined;graph:RailGraph}){
 const previous=useRef<Motion|undefined>(undefined);
 const animation=useRef<SVGAnimateTransformElement>(null);
 const before=previous.current;
 // The terminal position is always the latest authoritative sample. Smooth a
 // same-edge update only between two committed samples; never extrapolate.
 const values=(()=> {
  if(!before||!motion||motion.status!=='RUNNING'||before.tripId!==motion.tripId||!motion.edgeId||before.edgeId!==motion.edgeId||before.edgeDistanceM>=motion.edgeDistanceM||matchMedia('(prefers-reduced-motion: reduce)').matches)return '';
  const edge=graph.edge(motion.edgeId),end=pointAlongEdge(edge,motion.edgeDistanceM);
  return Array.from({length:9},(_,i)=>{
    const sample=pointAlongEdge(edge,Math.round(before.edgeDistanceM+i*(motion.edgeDistanceM-before.edgeDistanceM)/8));
    return ((sample[0]-end[0])*100).toFixed(3)+' '+((end[1]-sample[1])*100).toFixed(3);
  }).join(';');
 })();
 useLayoutEffect(()=>{previous.current=motion??undefined;if(values)animation.current?.beginElement();},[motion,values]);
 return values?<animateTransform ref={animation} attributeName="transform" type="translate" additive="sum" begin="indefinite" dur="320ms" fill="remove" values={values}/>:null;
}
