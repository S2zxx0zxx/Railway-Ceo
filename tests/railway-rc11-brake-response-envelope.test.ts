import {describe,expect,it} from 'vitest';
import {continuousSpeedEnvelope,sampleContinuousEdge,type ContinuousEdge} from '../src/rail/movement/continuous-envelope';
import {continuousRunningTimeline} from '../src/rail/movement/continuous-timeline';
import {continuousMovementWork} from '../src/rail/movement/continuous-work';

const flat:ContinuousEdge={distanceM:100,physics:{
  adhesionBps:10000,poweredMassKg:1000,brakedMassKg:1000,consistMassKg:1000,powerW:100000,
  maximumTractiveEffortN:1000,maximumServiceBrakeN:1000,davisA_N:0,davisB_NPerMps:0,
  davisC_NPerMpsSquared:0,curveResistanceN:0,gradientPermille:0,trackSpeedKmh:72,
}};
const delay={reactionMs:2000,buildUpMs:3000};

describe('RC11 calibrated response in the authoritative continuous trajectory',()=>{
  it('admits the greatest feasible whole mm/s, coasts through response, and stops at the exact endpoint',()=>{
    const instant=continuousSpeedEnvelope([flat])[0],edge={...flat,brakeResponse:delay};
    const p=continuousRunningTimeline([edge]).crossings[0].profile;
    expect(instant.peakMmPerS).toBe(10000);
    // a=b=1 m/s², v²/2 + 5 v + v²/2 <= 100 m.
    expect(p.peakMmPerS).toBe(7807);
    const v=p.peakMmPerS/1000,next=v+0.001;
    expect(v*v+5*v).toBeLessThanOrEqual(100);
    expect(next*next+5*next).toBeGreaterThan(100);
    expect(p.brakeResponse).toEqual({...delay,holdS:5});
    expect(p.durationS).toBeGreaterThan(instant.durationS);
    const brakeStart=p.accelS+p.cruiseS;
    const request=sampleContinuousEdge(p,brakeStart-5),engagement=sampleContinuousEdge(p,brakeStart);
    expect(request.speedMmPerS).toBe(p.peakMmPerS);
    expect(engagement.speedMmPerS).toBe(p.peakMmPerS);
    expect(engagement.distanceM-request.distanceM).toBeCloseTo(5*v,9);
    expect(sampleContinuousEdge(p,brakeStart+0.1).speedMmPerS).toBeLessThan(p.peakMmPerS);
    expect(sampleContinuousEdge(p,p.durationS)).toEqual({distanceM:100,speedMmPerS:0});
  });

  it('constrains incoming speed across edges before reaching a short station approach',()=>{
    const [before,final]=continuousSpeedEnvelope([
      {...flat,distanceM:1000},{...flat,distanceM:60,brakeResponse:delay},
    ]);
    // With a 60 m approach, v²/2+5v <= 60 moved the entry cap upstream.
    expect(before.exitMmPerS).toBe(7041);
    expect(final.entryMmPerS).toBe(before.exitMmPerS);
    expect(final.exitMmPerS).toBe(0);
    expect(final.cruiseS).toBeGreaterThanOrEqual(5);
  });

  it('accounts for the hold with the same work/duration profile, without crediting premature braking',()=>{
    const edge={...flat,physics:{...flat.physics,davisA_N:100},brakeResponse:delay};
    const work=continuousMovementWork([edge])[0],p=work.profile;
    const cruise=work.parts.find(i=>i.phase==='cruise')!;
    expect(cruise.durationS).toBe(p.cruiseS);
    expect(cruise.durationS).toBeGreaterThanOrEqual(5);
    expect(cruise.brakingJ).toBe(0);
    expect(cruise.tractionJ).toBeCloseTo(cruise.distanceM*100,9);
    expect(work.tractionJ-work.brakingJ).toBeCloseTo(100*100,8);
  });

  it('preserves the exact legacy result at zero configured delay and rejects unsupported holds',()=>{
    expect(continuousSpeedEnvelope([{...flat,brakeResponse:{reactionMs:0,buildUpMs:0}}]))
      .toEqual(continuousSpeedEnvelope([flat]));
    expect(()=>continuousSpeedEnvelope([{...flat,physics:{...flat.physics,gradientPermille:-10},brakeResponse:delay}]))
      .toThrow('cannot hold speed without braking');
    expect(()=>continuousSpeedEnvelope([{...flat,brakeResponse:{reactionMs:1.25,buildUpMs:3}}]))
      .toThrow('integer');
  });
});
