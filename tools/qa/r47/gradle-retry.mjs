import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
/** Retry only positively identified repository HTTP throttling. Compilation,
 * verification, signing and other build failures are never converted to PASS. */
export async function runGradle(args,cwd,{command='bash',maxAttempts=3,backoffMs=2000,evidenceDirectory='r47-native-evidence',onAttempt=()=>{}}={}){
 if(!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>3)throw Error('Invalid Gradle retry bound');
 const rows=[];mkdirSync(evidenceDirectory,{recursive:true});
 for(let attempt=1;attempt<=maxAttempts;attempt++){
  const started=performance.now(),r=spawnSync(command,args,{cwd,encoding:'utf8',maxBuffer:64000000});
  const output=(r.stdout??'')+(r.stderr??'');process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');
  const throttled=r.status!==0&&/Received status code 429 from server: Too Many Requests/.test(output)&&/Could not (?:GET|HEAD|resolve|get resource)/.test(output);
  rows.push({attempt,exitCode:r.status,signal:r.signal,error:r.error?.message??null,throttled,elapsedMs:performance.now()-started,outputSha256:createHash('sha256').update(output).digest('hex')});
  writeFileSync(evidenceDirectory+'/gradle-attempts.json',JSON.stringify(rows,null,2)+'\n');onAttempt(rows.at(-1));
  if(r.status===0)return rows;
  if(!throttled||attempt===maxAttempts)throw Error('Gradle failed '+r.status+(throttled?' after bounded HTTP 429 retries':''));
  await delay(backoffMs*attempt);
 }
}
