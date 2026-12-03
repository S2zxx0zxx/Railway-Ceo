// Polynomial metadata only for opted-in progressive braking. Coefficients
// ascend in degree and intervals use normalized, dimensionless time.
type Poly = readonly number[];
export function evaluateRamp(p:Poly,x:number){
  let y=0;
  for(let i=p.length-1;i>=0;i--) y=y*x+p[i];
  return y;
}
export function multiplyRamp(p:Poly,q:Poly){
  const out=new Array<number>(p.length+q.length-1).fill(0);
  for(let i=0;i<p.length;i++)for(let j=0;j<q.length;j++)out[i+j]+=p[i]*q[j];
  return out;
}
export function subRamp(p:Poly,a:number,b:number){
  let q=[0];
  for(let i=p.length-1;i>=0;i--){
    q=multiplyRamp(q,[a,b-a]);
    q[0]+=p[i];
  }
  return q;
}
export function rampMean(p:Poly,a=0,b=1){
  return (a===0&&b===1?p:subRamp(p,a,b)).reduce((sum,x,i)=>sum+x/(i+1),0);
}
const derivative=(p:Poly)=>p.slice(1).map((x,i)=>x*(i+1));

/** Derivative roots partition the polynomial into monotonic spans; isolate
 * threshold crossings with a fixed binary64 bisection budget. Tangencies
 * without a sign change do not affect any clipped integral. */
export function rampCrossings(p:Poly,target:number,limit=1):number[]{
  let end=p.length;
  while(end>1&&p[end-1]===0)end--;
  if(end<=1)return [];
  const active=p.slice(0,end);
  if(end===2){
    const x=(target-active[0])/active[1];
    return x>0&&x<limit?[x]:[];
  }
  const nodes=[0,...rampCrossings(derivative(active),0,limit),limit];
  const roots:number[]=[];
  for(let i=1;i<nodes.length;i++){
    let a=nodes[i-1],b=nodes[i];
    const q=evaluateRamp(active,a)-target,r=evaluateRamp(active,b)-target;
    if(q===0&&a>0)roots.push(a);
    if(q*r<0){
      const negative=q<0;
      for(let j=0;j<53;j++){
        const m=(a+b)/2;
        if(m===a||m===b)break;
        if((evaluateRamp(active,m)-target<0)===negative)a=m;else b=m;
      }
      roots.push((a+b)/2);
    }
  }
  return roots;
}

export function rampExtremes(p:Poly){
  const y=[0,...rampCrossings(derivative(p),0),1].map(x=>evaluateRamp(p,x));
  return {low:Math.min(...y),high:Math.max(...y)};
}

export function rampClippedIntegral(p:Poly,cap:number,until:number){
  if(cap<=0||until<=0)return 0;
  const nodes=[0,...rampCrossings(p,0,until),...rampCrossings(p,cap,until),until].sort((a,b)=>a-b);
  let sum=0;
  for(let i=1;i<nodes.length;i++){
    const a=nodes[i-1],b=nodes[i],middle=evaluateRamp(p,(a+b)/2);
    sum+=(b-a)*(middle<=0?0:middle>=cap?cap:Math.max(0,Math.min(cap,rampMean(p,a,b))));
  }
  return sum;
}
