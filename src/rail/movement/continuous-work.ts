import { integer } from '../../domain/units';
import { continuousSpeedEnvelope, type ContinuousEdge } from './continuous-envelope';

import { evaluateRamp, multiplyRamp, rampCrossings, rampExtremes, rampMean, subRamp } from './ramp-polynomial';

type Profile = ReturnType<typeof continuousSpeedEnvelope>[number];
type Phase = 'accelerate' | 'cruise' | 'brake';
type WheelPart = Readonly<{
  phase:Phase;durationS:number;distanceM:number;entryMps:number;exitMps:number;
  tractionJ:number;brakingJ:number;tractionPowerLowerW:number;tractionPowerUpperW:number;
  tractionForce:Readonly<{baseN:number;linearNPerMps:number;quadraticNPerMpsSquared:number}>;
  powerPolynomialW?:readonly number[];
}>;

function fail(message: string): never {
  throw new RangeError('RC-15/16 motion work: ' + message);
}

function finite(n: number, label: string) {
  if (!Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER) fail('unrepresentable ' + label);
  return n;
}

/**
 * Compute mechanical work for the same calibrated trajectory that determines
 * movement. Units: speeds m/s, durations s, force N, power W, work J.
 *
 * During each analytic phase v(t) is linear and:
 *    F_wheel(v) = m_eff*a + A + B*v + C*v² + F_curve + m*g*sin(theta).
 * Wheel power is v*F_wheel(v). Signed work is split at a zero of F_wheel so
 * braking cannot offset traction even while crossing from one to the other
 * inside a phase. This is mechanical work, not a claim of energy returned
 * to the grid; no credit may be booked until an acceptance policy applies.
 */
export function continuousWheelWorkForVerifiedProfile(edge: ContinuousEdge, profile: Profile) {
  const mass = edge.physics.consistMassKg + (edge.rotatingMassKg ?? 0);
  const p = edge.physics;
  const gradeForce = p.consistMassKg * 9.80665 * (p.gradientPermille / Math.hypot(1000, p.gradientPermille));
  const resistanceAtZero = p.davisA_N + p.curveResistanceN + gradeForce;
  const B = p.davisB_NPerMps, C = p.davisC_NPerMpsSquared;
  const peak = profile.peakMmPerS / 1000;
  const ramp=profile.brakeRamp, rampExit=ramp ? ramp.exitMmPerS/1000 : peak;
  const phases: readonly (readonly [Phase, number, number, number])[] = [
    ['accelerate', profile.entryMmPerS / 1000, peak, profile.accelS],
    ['cruise', peak, peak, profile.cruiseS],
    ['brake', rampExit, profile.exitMmPerS / 1000, profile.brakeS-(ramp?.durationS??0)],
  ];

  const parts = phases.flatMap<WheelPart>(([phase, fromMps, toMps, durationS]) => {
    const progressive = phase==='brake'&&ramp ? (() => {
      // v(x)=v0-dv*x² and F(x)=a+b*v+c*v²+m*dv/dt.
      const dv=peak-rampExit, speed=[peak,0,-dv], square=multiplyRamp(speed,speed);
      const force=square.map((y,i)=>C*y+B*(speed[i]??0)+(i===0?resistanceAtZero:i===1?-2*mass*dv/ramp.durationS:0));
      const power=multiplyRamp(speed,force);
      const nodes=[0,...rampCrossings(force,0),1];
      return nodes.slice(1).map((end,j)=>{
        const start=nodes[j], durationS=ramp.durationS*(end-start);
        const powerPolynomialW=Object.freeze(subRamp(power,start,end));
        const workJ=finite(durationS*rampMean(powerPolynomialW),'progressive wheel work');
        const {low,high}=rampExtremes(powerPolynomialW);
        return Object.freeze({
          phase,durationS,distanceM:durationS*rampMean(speed,start,end),entryMps:evaluateRamp(speed,start),exitMps:evaluateRamp(speed,end),
          tractionJ:Math.max(0,workJ),brakingJ:Math.max(0,-workJ),
          tractionPowerLowerW:Math.max(0,low),tractionPowerUpperW:Math.max(0,high),
          tractionForce:Object.freeze({baseN:resistanceAtZero,linearNPerMps:B,quadraticNPerMpsSquared:C}),powerPolynomialW,
        });
      });
    })() : [];
    if (durationS === 0) return progressive;
    if (durationS < 0 || !Number.isFinite(durationS)) fail('invalid phase duration');
    const inertialForce = mass * ((toMps - fromMps) / durationS);
    const base = finite(resistanceAtZero + inertialForce, 'wheel demand');
    const force = (v: number) => finite(base + v * (B + C * v), 'wheel demand');
    const speed = (u: number) => fromMps + ((toMps - fromMps) * u);
    const breaks = [0, 1];
    const f0 = force(fromMps), f1 = force(toMps);
    if ((f0 < 0 && f1 > 0) || (f0 > 0 && f1 < 0)) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 56; i++) {
        const mid = lo + (hi - lo) / 2;
        if (mid === lo || mid === hi) break;
        const f = force(speed(mid));
        if (f === 0) { lo = hi = mid; break; }
        if ((f < 0) === (f0 < 0)) lo = mid; else hi = mid;
      }
      const zero = lo + (hi - lo) / 2;
      if (zero > 0 && zero < 1) breaks.splice(1, 0, zero);
    }

    return [...progressive,...breaks.slice(1).map((end, i) => {
      const start = breaks[i];
      const t = durationS * (end - start);
      const v0 = speed(start), v1 = speed(end), sum = v0 + v1;
      // Exact polynomial averages for a linear velocity ramp (also valid
      // for constant speed): no sampled electrical-power approximation.
      const avgV = sum / 2;
      const avgV2 = (v0 * v0 + v0 * v1 + v1 * v1) / 3;
      const avgV3 = sum * (v0 * v0 + v1 * v1) / 4;
      const workJ = finite(t * (base * avgV + B * avgV2 + C * avgV3), 'phase work');
      const tractionJ = Math.max(0, workJ), brakingJ = Math.max(0, -workJ);
      // On a positive-force interval both nonnegative v and F rise with v,
      // so the endpoints bound positive wheel power over that interval.
      const w0 = Math.max(0, finite(v0 * force(v0), 'wheel power'));
      const w1 = Math.max(0, finite(v1 * force(v1), 'wheel power'));
      return Object.freeze({
        phase, durationS: t, distanceM: t * avgV, entryMps: v0, exitMps: v1, tractionJ, brakingJ,
        tractionPowerLowerW: Math.min(w0, w1), tractionPowerUpperW: Math.max(w0, w1),
        tractionForce: Object.freeze({baseN: base, linearNPerMps: B, quadraticNPerMpsSquared: C}),
      });
    })];
  });
  const tractionJ = finite(parts.reduce((sum, part) => sum + part.tractionJ, 0), 'traction work');
  const brakingJ = finite(parts.reduce((sum, part) => sum + part.brakingJ, 0), 'braking work');
  return Object.freeze({profile, tractionJ, brakingJ, parts: Object.freeze(parts)});
}

/**
 * Solve the complete continuous block once: no synthetic independent profile
 * for energy. In dispatch use each returned profile as the movement source and
 * retain its matching work beside it. Explicit station stops and block splits
 * must be the same as in movement. This does not apply to legacy trapezoids.
 */
export function continuousMovementWork(edges: readonly ContinuousEdge[]) {
  return Object.freeze(continuousSpeedEnvelope(edges).map((profile, i) => continuousWheelWorkForVerifiedProfile(edges[i], profile)));
}

type MechanicalWork = ReturnType<typeof continuousWheelWorkForVerifiedProfile>;

/** Prefix of the exact signed work law at the same physical edge time. */
export function wheelWorkPrefix(wheel:MechanicalWork, elapsedS:number):MechanicalWork {
  if(elapsedS>=wheel.profile.durationS)return wheel;
  let remaining=Math.max(0,elapsedS);
  const parts:WheelPart[]=[];
  for(const part of wheel.parts){
    if(remaining<=0)break;
    if(remaining>=part.durationS){parts.push(part);remaining-=part.durationS;continue;}
    const fraction=remaining/part.durationS,v0=part.entryMps,v1=v0+(part.exitMps-v0)*fraction;
    const {baseN:a,linearNPerMps:b,quadraticNPerMpsSquared:c}=part.tractionForce;
    const polynomial=part.powerPolynomialW?subRamp(part.powerPolynomialW,0,fraction):undefined;
    const mean=polynomial?rampMean(polynomial):a*(v0+v1)/2+b*(v0*v0+v0*v1+v1*v1)/3+c*(v0+v1)*(v0*v0+v1*v1)/4;
    const work=mean*remaining;
    parts.push({...part,durationS:remaining,exitMps:v1,tractionJ:part.tractionJ>0?Math.max(0,work):0,
      brakingJ:part.brakingJ>0?Math.max(0,-work):0,...(polynomial?{powerPolynomialW:polynomial}:{})});
    break;
  }
  return {profile:{...wheel.profile,durationS:Math.max(0,elapsedS)},parts,
    tractionJ:parts.reduce((sum,p)=>sum+p.tractionJ,0),brakingJ:parts.reduce((sum,p)=>sum+p.brakingJ,0)};
}

/**
 * Convert each physical wheel interval to diesel shaft work using an explicit
 * traction transmission efficiency and shaft-driven auxiliary load. Returns
 * power bounds, not a fabricated constant operating point. Idle/off decisions,
 * knot-aware BSFC integration and fuel inventory close belong to the consumer.
 * Do not pass average power to a nonlinear BSFC map as an exact fuel result.
 */
export function dieselShaftWork(wheel: MechanicalWork, policy: {
  tractionEfficiencyBps: number;
  auxiliaryShaftPowerW: number;
}) {
  const efficiency = integer(policy.tractionEfficiencyBps, 'traction efficiency basis points', 1, 10000) / 10000;
  const aux = integer(policy.auxiliaryShaftPowerW, 'auxiliary shaft power W');
  const parts = wheel.parts.map(p => Object.freeze({
    phase: p.phase, durationS: p.durationS,
    shaftTractionJ: finite(p.tractionJ / efficiency, 'shaft traction'),
    shaftAuxiliaryJ: finite(aux * p.durationS, 'shaft auxiliaries'),
    shaftPowerLowerW: finite(p.tractionPowerLowerW / efficiency + aux, 'shaft power'),
    shaftPowerUpperW: finite(p.tractionPowerUpperW / efficiency + aux, 'shaft power'),
  }));
  return Object.freeze({
    parts: Object.freeze(parts),
    shaftWorkJ: finite(parts.reduce((sum, p) => sum + p.shaftTractionJ + p.shaftAuxiliaryJ, 0), 'shaft work'),
  });
}

const binomial3 = [1, 3, 3, 1];
const binomial6 = [1, 6, 15, 20, 15, 6, 1];

/** Integrate the product of two degree-three Bernstein polynomials on [0,1]. */
function cubicProductMean(a: readonly number[], b: readonly number[]) {
  let mean = 0;
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      mean += a[i] * b[j] * binomial3[i] * binomial3[j] / (7 * binomial6[i + j]);
    }
  }
  return mean;
}

/**
 * Variable-load diesel fuel mass for a continuous running block. Splits the
 * motion at every crossed BSFC knot and integrates P(v(t))*BSFC(P(v(t))).
 * Inputs are fractions of rated engine power (basis points), not throttle
 * notches. No extrapolation beyond the supplied, calibrated load domain.
 * Zero shaft demand uses an explicit idle/off policy; intervals with shaft
 * auxiliary demand remain loaded even while wheel power is negative.
 *
 * Output is unrounded binary64 SI mass/volume evidence. The inventory consumer
 * must round only once across the full journey and own reservations, event
 * atomicity, dwell/offline data and persistence.
 */
export function continuousDieselConsumption(wheels: readonly MechanicalWork[], policy: {
  tractionEfficiencyBps: number;
  auxiliaryShaftPowerW: number;
  ratedShaftPowerW: number;
  densityMgPerMl: number;
  zeroShaftMode: 'idle' | 'off';
  idleMassMgPerHour: number;
  bsfcCurve: readonly {loadBps: number; bsfcMgPerKWh: number}[];
}) {
  if (wheels.length === 0 || wheels.length > 100000) fail('invalid diesel block');
  const efficiency = integer(policy.tractionEfficiencyBps, 'traction efficiency basis points', 1, 10000) / 10000;
  const aux = integer(policy.auxiliaryShaftPowerW, 'auxiliary shaft power W');
  const rated = integer(policy.ratedShaftPowerW, 'rated shaft power W', 1);
  const density = integer(policy.densityMgPerMl, 'fuel density mg/mL', 1);
  const idleRate = integer(policy.idleMassMgPerHour, 'idle mass mg/h');
  if (policy.zeroShaftMode !== 'idle' && policy.zeroShaftMode !== 'off') fail('missing zero-shaft policy');
  if (policy.zeroShaftMode === 'idle' && idleRate === 0) fail('missing idle mass rate');
  if (policy.bsfcCurve.length < 2 || policy.bsfcCurve.length > 32) fail('invalid BSFC curve');
  const knots = policy.bsfcCurve.map((k, i) => {
    const load = integer(k.loadBps, 'BSFC load basis points', 0, 10000);
    if (i > 0 && load <= policy.bsfcCurve[i - 1].loadBps) fail('non-increasing BSFC load knots');
    return {power: rated * (load / 10000), bsfc: integer(k.bsfcMgPerKWh, 'BSFC mg/kWh', 1)};
  });

  let massMg = 0, compensation = 0;
  const addMass = (mass: number) => {
    const corrected = finite(mass, 'part fuel mass') - compensation;
    const next = finite(massMg + corrected, 'block fuel mass');
    compensation = (next - massMg) - corrected;
    massMg = next;
  };
  let loadedS = 0, idleS = 0, offS = 0;
  for (const w of wheels) for (const part of w.parts) {
    if (part.powerPolynomialW) {
      const p = part.tractionJ>0 ? part.powerPolynomialW.map((x,i)=>x/efficiency+(i===0?aux:0)) : [aux];
      const powerBounds=rampExtremes(p);
      const lo=Math.max(aux,powerBounds.low), hi=Math.max(aux,powerBounds.high);
      if (hi===0) {
        if(policy.zeroShaftMode==='idle'){idleS+=part.durationS;addMass(part.durationS*(idleRate/3600));}
        else offS+=part.durationS;
        continue;
      }
      if (lo<knots[0].power||hi>knots[knots.length-1].power)fail('shaft load outside calibrated BSFC knots');
      const nodes=[0,...knots.flatMap(k=>rampCrossings(p,k.power)),1].sort((a,b)=>a-b);
      loadedS+=part.durationS;
      for(let j=1;j<nodes.length;j++){
        const a=nodes[j-1],b=nodes[j],power=evaluateRamp(p,(a+b)/2);
        const i=knots.findIndex((k,i)=>i>0&&power<=k.power);
        if(i<1)fail('uncovered progressive shaft load');
        const lower=knots[i-1],upper=knots[i],slope=(upper.bsfc-lower.bsfc)/(upper.power-lower.power);
        const elapsed=part.durationS*(b-a), local=subRamp(p,a,b);
        const rate=local.map((x,k)=>k===0?lower.bsfc+(x-lower.power)*slope:x*slope);
        addMass(rampMean(multiplyRamp(local,rate))*elapsed/3600000);
      }
      continue;
    }
    const lo = Math.min(part.entryMps, part.exitMps), hi = Math.max(part.entryMps, part.exitMps);
    const {baseN, linearNPerMps: B, quadraticNPerMpsSquared: C} = part.tractionForce;
    // Signed work intervals were isolated upstream. A braking part draws
    // only stated auxiliaries, irrespective of its potential regeneration.
    const traction = part.tractionJ > 0;
    const force = (v: number) => traction ? Math.max(0, baseN + v * (B + C * v)) : 0;
    // Evaluation of the same rated boundary via force*speed and the
    // transmission inverse can differ by one binary floating-point ULP.
    // Only snap representational overshoot; real over-rating still fails.
    const ratedBoundary=knots[knots.length-1].power;
    const normalizePower=(w:number)=>w>ratedBoundary&&w-ratedBoundary<=4*Number.EPSILON*ratedBoundary?ratedBoundary:w;
    const power = (v: number) => normalizePower(finite(aux + v * force(v) / efficiency, 'shaft power'));
    const low = power(lo), high = power(hi);
    if (high === 0) {
      if (policy.zeroShaftMode === 'idle') {
        idleS += part.durationS;
        addMass(part.durationS * (idleRate / 3600));
      } else offS += part.durationS;
      continue;
    }
    if (low < knots[0].power || high > knots[knots.length - 1].power) fail('shaft load outside calibrated BSFC knots');
    loadedS += part.durationS;
    const crossing = (target: number) => {
      let a = lo, b = hi;
      for (let j = 0; j < 56; j++) {
        const mid = a + (b - a) / 2;
        if (mid === a || mid === b) break;
        if (power(mid) < target) a = mid; else b = mid;
      }
      return a + (b - a) / 2;
    };

    let start = lo;
    for (let i = 1; i < knots.length; i++) {
      const a = knots[i - 1], b = knots[i];
      if (b.power < low || (b.power === low && low < high)) continue;
      const end = b.power >= high ? hi : crossing(b.power);
      const length = end - start;
      const duration = hi === lo ? part.durationS : part.durationS * (length / (hi - lo));
      if (duration > 0) {
        // Bernstein form of v*F(v); all P coefficients lie within
        // the enclosing monotone endpoints on a positive-traction part.
        const f0 = force(start), f2 = force(end);
        const f1 = traction ? Math.min(f2, f0 + (B + 2 * C * start) * length / 2) : 0;
        const powerCoefficients = [
          start * f0,
          (2 * start * f1 + end * f0) / 3,
          (start * f2 + 2 * end * f1) / 3,
          end * f2,
        ].map(x => normalizePower(x / efficiency + aux));
        const coefficients = powerCoefficients.map(p => {
          const fraction = Math.max(0, Math.min(1, (p - a.power) / (b.power - a.power)));
          return a.bsfc + (b.bsfc - a.bsfc) * fraction;
        });
        addMass(cubicProductMean(powerCoefficients, coefficients) * (duration / 3600000));
      }
      if (end === hi) break;
      start = end;
    }
  }
  return Object.freeze({massMg, volumeMl: massMg / density, loadedS, idleS, offS});
}
