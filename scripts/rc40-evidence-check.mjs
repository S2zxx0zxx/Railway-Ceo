import { execFileSync } from 'node:child_process';
import { createReadStream, readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, relative, resolve, isAbsolute } from 'node:path';

const root=process.cwd(),git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
const reportPath=process.argv[2];
if(!reportPath)throw new Error('Usage: node scripts/rc40-evidence-check.mjs <independently collected evidence index>');
const report=JSON.parse(readFileSync(reportPath,'utf8'));
const head=git('rev-parse','HEAD'),tree=git('rev-parse','HEAD^{tree}');
const errors=[];
const need=(ok,message)=>{if(!ok)errors.push(message);};
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
need(report.schemaVersion===1,'Unrecognized evidence index schema');
need(report.head===head&&report.tree===tree,'Evidence targets a different commit or tree');
let remoteMain='';
try {
 const remote=execFileSync('git',['ls-remote','--exit-code','origin','refs/heads/main'],{cwd:root,encoding:'utf8',timeout:30_000,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}});
 remoteMain=remote.trim().split(/\s+/)[0]??'';
} catch { /* Inability to independently resolve main is a failed gate. */ }
need(report.mainHead===head&&remoteMain===head&&!git('status','--porcelain','--untracked-files=no'),'Checkout does not match verified clean remote main');
const evidenceRoot=dirname(realpathSync(reportPath));
async function artifactMatches(path,expectedSha){
 if(typeof path!=='string'||isAbsolute(path)||!sha(expectedSha))return false;
 try{
  const file=realpathSync(resolve(evidenceRoot,path)),rel=relative(evidenceRoot,file);
  if(!rel||rel==='..'||rel.startsWith('../')||isAbsolute(rel))return false;
  const hash=createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);
  return hash.digest('hex')===expectedSha;
 }catch{return false;}
}
const checks=Array.isArray(report.checks)?report.checks:[];
const checkedFiles=new Map();
for(const name of ['game','android-webview','android-guest','save-and-replay','fleet-terminal-5001','fleet-100','fleet-1000','economy-active','economy-freight-active','package-integrity','android-private-physical']){
 const matching=checks.filter(c=>c?.name===name);
 const ok=matching.length===1&&matching[0].head===head&&matching[0].passed===true&&await artifactMatches(matching[0].artifactPath,matching[0].artifactSha256);
 need(ok,name+' lacks an exact-head successful evidence artifact');
 if(ok)checkedFiles.set(name,resolve(evidenceRoot,matching[0].artifactPath));
}
const hash64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const positive=x=>typeof x==='string'&&/^[1-9]\d*$/.test(x);
let sourceEconomy=[];
try {
 const file=checkedFiles.get('economy-active');
 if(file)sourceEconomy=readFileSync(file,'utf8').trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
} catch { errors.push('Active economy artifact is not valid NDJSON'); }
for(const difficulty of ['easy','realism']){
 let prior=0,configuration;
 for(const day of [1,7,30,90,365]){
  const rows=sourceEconomy.filter(x=>x?.choice?.difficulty===difficulty&&x?.sample?.horizon===day);
  const sample=rows[0]?.sample;
  const checksPassed=rows.length===1&&sample.stage==='HEALTHY'&&sample.debtMinor==='0'&&sample.stopped===''&&
     Number.isSafeInteger(sample.trips)&&sample.trips>prior&&hash64(sample.checksum)&&hash64(sample.configurationSha256)&&
     (!configuration||sample.configurationSha256===configuration)&&
     (day!==365||(positive(sample.cashChangeMinor)&&positive(sample.accountingProfitMinor)));
  need(checksPassed,difficulty+' lacks active economics evidence at day '+day);
  if(checksPassed){prior=sample.trips;configuration=sample.configurationSha256;}
 }
}
let freight=[];
try {
 const file=checkedFiles.get('economy-freight-active');
 if(file)freight=readFileSync(file,'utf8').trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line))
  .filter(x=>x?.mode==='funded-electric-freight');
} catch { errors.push('Active freight economy artifact is not valid NDJSON'); }
let priorFreight=0;
for(const days of [1,7,30,90,365]){
 const rows=freight.filter(x=>x.days===days), sample=rows[0];
 const evidence=rows.length===1&&Number.isSafeInteger(sample.trips)&&sample.trips>priorFreight&&hash64(sample.checksum)&&
  hash64(sample.configurationSha256)&&(days!==365||(positive(sample.accountingProfitMinor)&&positive(sample.cashChangeAfterStartupCapexMinor)));
 need(evidence,'Industrial freight lacks active, full-cost evidence at day '+days);
 if(evidence)priorFreight=sample.trips;
}
for(const tier of [100,1000]){
 let passed=false;
 try {
  const file=checkedFiles.get('fleet-'+tier);
  if(file){
   const row=JSON.parse(readFileSync(file,'utf8')), a=row.a,b=row.b;
   passed=row.tier===tier&&a.n===tier&&b.n===tier&&a.settlements===tier&&b.settlements===tier&&
    a.eventBudget===256&&b.eventBudget===1024&&hash64(a.checksum)&&a.checksum===b.checksum&&
    a.elapsedMs>0&&b.elapsedMs>0&&a.elapsedMs+b.elapsedMs<900000&&
    JSON.stringify(a.metrics)===JSON.stringify(b.metrics)&&a.metrics?.reservedMinor==='0';
  }
 } catch { /* Invalid or malformed workload report stays failed. */ }
 need(passed,'Fleet '+tier+' lacks measured, deadline-bounded equal replay and settlement evidence');
}
let terminalLifetime=false;
try{
 const file=checkedFiles.get('fleet-terminal-5001');
 if(file){
  const r=JSON.parse(readFileSync(file,'utf8'));
  terminalLifetime=r.scope==='SYNTHETIC_NOT_PRODUCTION'&&r.n===5001&&r.settlements===5001&&r.eventBudget===1024&&
    r.deadlineMs===900000&&Number.isFinite(r.elapsedWallMs)&&r.elapsedMs>0&&r.elapsedWallMs>=r.elapsedMs&&r.elapsedWallMs<r.deadlineMs&&
    hash64(r.checksum)&&hash64(r.configurationSha256)&&r.metrics?.completedTrips===5001&&r.metrics?.reservedMinor==='0'&&
    Array.isArray(r.metrics?.inventory)&&r.metrics.inventory.length>0&&r.metrics.inventory.every(x=>x.reserved==='0');
 }
}catch{ /* A missing, counterfeit-shape or incomplete artifact is not positive evidence. */ }
need(terminalLifetime,'The 5,001-terminal synthetic run lacks complete deadline-bounded replay evidence');
const ledger='docs/railway/RC_MASTER_40_CONSOLIDATED_REMEDIATION.csv';
const dispositionKey=(id,kind)=>id+':'+kind;
const entries=readFileSync(ledger,'utf8').split(/\r?\n/).slice(1).filter(line=>line.length);
const residuals=entries.map(line=>line.match(/^([\w./-]+),([\w-]+),([A-Z_]+),/)).filter(Boolean);
need(residuals.length===entries.length,'Some consolidated ledger rows could not be validated');
const open=residuals.filter(([, ,kind,state])=>['OPEN','CARRY_FORWARD','PARTIAL','BLOCKED','FINAL_REGRESSION_REQUIRED'].includes(state)&&
 ['package','owner-remediation','remediation-batch','explicit-residual','historical-defect','historical-verification'].includes(kind));
need(open.length===0,open.length+' consolidated ledger rows remain open, including '+open.slice(0,8).map(([,id,kind])=>dispositionKey(id,kind)).join(', '));
const dispositions=Array.isArray(report.dispositions)?report.dispositions:[];
const expectedDispositions=[
 ...Array.from({length:40},(_,i)=>['RC-'+String(i+1).padStart(2,'0'),'package']),
 ...Array.from({length:12},(_,i)=>['F'+String(i+1).padStart(2,'0'),'remediation-batch']),
 ...Array.from({length:15},(_,i)=>['F'+String(i+1).padStart(2,'0'),'owner-remediation']),
];
for(const [id,kind] of expectedDispositions){
 const rows=dispositions.filter(x=>x?.id===id&&x?.kind===kind);
 need(rows.length===1&&rows[0].status==='verified'&&await artifactMatches(rows[0].evidencePath,rows[0].evidenceSha256),dispositionKey(id,kind)+' is not independently closed');
}
const result={head,tree,scope:'Evidence consistency only; verify independently collected workflow, artifact and merge provenance separately.',metadataGatePassed:errors.length===0,errors};
console.log(JSON.stringify(result,null,2));
if(errors.length)process.exitCode=1;
