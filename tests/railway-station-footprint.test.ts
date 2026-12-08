import {expect,it} from 'vitest';
import {stationFootprint} from '../src/ui/railway/station-footprint';

it('counts distinct configured commercial departures, not train models, licences or relocation',()=>{
 const x={origin:'n-origin',destination:'n-dest',route:{edgeIds:['path-a'],distanceM:2001},stations:[{id:'a',name:'Start'},{id:'z',name:'Terminal'}],claims:[{}]} as unknown as Parameters<typeof stationFootprint>[0][number];
 const alternative={...x,route:{...x.route,edgeIds:['path-b1','path-b2'],distanceM:2100}};
 expect(stationFootprint([x,x,alternative,{...x,destination:x.origin},{...x,origin:'another'},{...x,relocationYardId:'relocation'},{...x,claims:[]}],'n-origin'))
  .toEqual({paths:2,longestM:2100,destinations:[['z','Terminal']]});
 expect(stationFootprint([x],'isolated')).toEqual({paths:0,longestM:0,destinations:[]});
});
