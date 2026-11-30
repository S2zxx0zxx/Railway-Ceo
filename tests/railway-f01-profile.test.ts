import {it,expect} from 'vitest';
import {beginRailwayProfile} from '../src/rail/profiling';
import {createProfile} from '../tools/stress/f01-profile';
it('F01 records nested calls without altering domain results and counts active spans',()=>{
 let now=0;const p=createProfile(()=>({wallMs:now,cpuUserUs:now*1000,rssBytes:100+now}));
 try{const a=beginRailwayProfile('outer');now=2;const b=beginRailwayProfile('inner');now=5;b();b();expect(p.snapshot().outer.active).toBe(1);now=9;a();expect(p.snapshot().outer).toMatchObject({started:1,completed:1,active:0,wallTotalMs:9,cpuUserTotalUs:9000,sampledPeakRssBytes:109});expect(p.snapshot().inner).toMatchObject({started:1,completed:1,wallTotalMs:3,cpuUserTotalUs:3000});}finally{p.stop();}
 beginRailwayProfile('disabled')();expect(p.snapshot().disabled).toBeUndefined();
});
