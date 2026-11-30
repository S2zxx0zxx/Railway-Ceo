import {it,expect} from 'vitest';
import {beginRailwayProfile} from '../src/rail/profiling';
import {createProfile} from '../tools/stress/f01-profile';
it('F01 records nested calls without altering domain results and counts active spans',()=>{
 let now=0;const p=createProfile(()=>({wallMs:now,cpuUserUs:now*1000,rssBytes:100+now}));
 try{const a=beginRailwayProfile('outer');now=2;const b=beginRailwayProfile('inner');now=5;b();b();expect(p.snapshot().outer.active).toBe(1);now=9;a();expect(p.snapshot().outer).toMatchObject({started:1,completed:1,active:0,wallTotalMs:9,cpuUserTotalUs:9000,sampledPeakRssBytes:109});expect(p.snapshot().inner).toMatchObject({started:1,completed:1,wallTotalMs:3,cpuUserTotalUs:3000});}finally{p.stop();}
 beginRailwayProfile('disabled')();expect(p.snapshot().disabled).toBeUndefined();
});

it('F01 measures actual movement occupancy without mutating aggregate authority',async()=>{
 const {fixture}=await import('./fixtures/railway-r39');
 const {performance}=await import('node:perf_hooks');
 const p=createProfile(()=>{const cpu=process.cpuUsage(),m=process.memoryUsage();return {wallMs:performance.now(),cpuUserUs:cpu.user,cpuSystemUs:cpu.system,rssBytes:m.rss,heapUsedBytes:m.heapUsed};});
 try{
  const f=await fixture(),c=f.authority;
  await c.quoteTrip({quoteId:'f01-occupancy-quote',trainId:'t1',templateId:'service-template'},c.snapshot().checksum);
  await c.dispatch({commandId:'f01-occupancy-command',quoteId:'f01-occupancy-quote'},c.snapshot().checksum);
  const before=c.snapshot().checksum,view=await c.inspectMovement();
  expect(view.trips).toHaveLength(1);expect(c.snapshot().checksum).toBe(before);
  const rows=p.snapshot();expect(rows['movement.occupancy'].completed).toBeGreaterThan(0);expect(rows['operations.replay'].completed).toBeGreaterThan(0);
  for(const name of ['movement.occupancy','operations.replay']){expect(rows[name].active).toBe(0);expect(rows[name].cpuUserTotalUs).not.toBeNull();expect(rows[name].sampledPeakRssBytes).toBeGreaterThan(0);}
  console.log('F01_ACTUAL_MOVEMENT_PROFILE '+JSON.stringify({scope:'one synthetic trip; not fleet capacity acceptance',checksum:before,stages:rows}));
 }finally{p.stop();}
},30000);
