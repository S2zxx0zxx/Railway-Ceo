import {describe,expect,it} from 'vitest';
import {continuousSpeedEnvelope,sampleContinuousEdge,type ContinuousEdge} from '../src/rail/movement/continuous-envelope';
import {continuousRunningTimeline} from '../src/rail/movement/continuous-timeline';
import {continuousMovementWork,continuousDieselConsumption} from '../src/rail/movement/continuous-work';
import {continuousElectricEnergy} from '../src/rail/movement/continuous-electric';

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

describe('RC11 explicit linear force build-up',()=>{
  const progressive={reactionMs:2000,buildUpMs:6000,mode:'linear-force-v1' as const};
  it('uses the maximum feasible speed and samples quadratic speed during a full build-up',()=>{
    const p=continuousSpeedEnvelope([{...flat,brakeResponse:progressive}])[0];
    const v=p.peakMmPerS/1000, T=6, r=2, g=(q:number)=>q*q+(r+T/2)*q-T*T/24;
    // d(v)=v²/(2a) + v*r + v²/(2b) + v*T/2 - b*T²/24, a=b=1.
    expect(v).toBeGreaterThan(3);
    expect(g(v)).toBeLessThanOrEqual(100);
    expect(g(v+0.001)).toBeGreaterThan(100);
    expect(p.brakeResponse?.holdS).toBe(2);
    expect(p.brakeRamp).toMatchObject({durationS:6});
    const engage=p.accelS+p.cruiseS, before=sampleContinuousEdge(p,engage), middle=sampleContinuousEdge(p,engage+3);
    expect(middle.speedMmPerS).toBeCloseTo(p.peakMmPerS-750,8);
    expect(middle.distanceM-before.distanceM).toBeCloseTo(3*v-0.75,10);
    const end=sampleContinuousEdge(p,engage+6);
    expect(end.speedMmPerS).toBeCloseTo(p.peakMmPerS-3000,8);
    expect(end.distanceM-before.distanceM).toBeCloseTo(6*v-6,10);
  });

  it('can stop during the ramp and never accrues a full service brake tail',()=>{
    const p=continuousSpeedEnvelope([{...flat,distanceM:1,brakeResponse:{...progressive,reactionMs:0}}])[0];
    const v=p.peakMmPerS/1000, g=(q:number)=>q*q/2+Math.sqrt(12*q)*2*q/3;
    expect(g(v)).toBeLessThanOrEqual(1);
    expect(g(v+0.001)).toBeGreaterThan(1);
    expect(p.brakeRamp?.durationS).toBeCloseTo(Math.sqrt(12*v),10);
    expect(p.brakeRamp?.exitMmPerS).toBe(0);
    expect(p.brakeS).toBe(p.brakeRamp?.durationS);
    expect(sampleContinuousEdge(p,p.durationS)).toEqual({distanceM:1,speedMmPerS:0});
  });

  it('reconciles nonlinear-force work, both energy engines, and exactly conserved electrical recovery',()=>{
    const edge={...flat,physics:{...flat.physics,davisA_N:100},brakeResponse:progressive};
    const w=continuousMovementWork([edge])[0];
    const braking=w.parts.filter(x=>x.phase==='brake'&&x.powerPolynomialW);
    expect(braking.some(x=>x.tractionJ>0)).toBe(true);
    expect(braking.some(x=>x.brakingJ>0)).toBe(true);
    expect(w.parts.reduce((sum,x)=>sum+x.distanceM,0)).toBeCloseTo(edge.distanceM,9);
    expect(w.parts.reduce((sum,x)=>sum+x.durationS,0)).toBeCloseTo(w.profile.durationS,9);
    expect(w.tractionJ-w.brakingJ).toBeCloseTo(100*100,7);
    const fuel=continuousDieselConsumption([w],{
      tractionEfficiencyBps:10000,auxiliaryShaftPowerW:0,ratedShaftPowerW:25000,
      densityMgPerMl:800,zeroShaftMode:'off',idleMassMgPerHour:0,
      bsfcCurve:[{loadBps:0,bsfcMgPerKWh:240000},{loadBps:10000,bsfcMgPerKWh:240000}],
    });
    expect(fuel.massMg).toBeCloseTo(w.tractionJ*240000/3600000,7);
    const power=continuousElectricEnergy([w],{
      tractionEfficiencyBps:10000,regenerationEfficiencyBps:10000,maximumRegenerativeElectricalPowerW:100000,
      movingAuxiliaryPowerW:0,stationaryAuxiliaryPowerW:0,stationaryDurationUs:0,storageHeadroomJ:137,
      sinkPriority:'storage-first',edgeAllocations:[{gridPowerW:100000,storagePowerW:100000}],
    });
    expect(power.storageAcceptedMicroJ).toBe('137000000');
    expect(BigInt(power.gridExportMicroJ)+BigInt(power.storageAcceptedMicroJ)+BigInt(power.rejectedPotentialMicroJ)).toBe(BigInt(power.potentialRecoveryMicroJ));
    expect(Number(power.potentialRecoveryMicroJ)/1e6).toBeCloseTo(w.brakingJ,5);
    expect(power.quantity).toBe(String(Math.ceil(w.tractionJ/3600)));
  });
});
