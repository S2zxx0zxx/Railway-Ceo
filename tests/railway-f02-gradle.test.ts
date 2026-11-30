import {it,expect} from 'vitest';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
it('R47 retries actual transient HTTP 429 subprocess failures within three attempts',async()=>{
 // @ts-expect-error Node-only JavaScript QA helper, outside product runtime
 const {runGradle}=await import('../tools/qa/r47/gradle-retry.mjs');
 const dir=mkdtempSync(join(tmpdir(),'railway-gradle-'));
 try{
  writeFileSync(join(dir,'build.cjs'),`const fs=require('fs');let n=fs.existsSync('count')?+fs.readFileSync('count'):0;fs.writeFileSync('count',String(++n));if(n<3){console.error('Could not GET dependency. Received status code 429 from server: Too Many Requests');process.exit(1);}`);
  const rows=await runGradle(['build.cjs'],dir,{command:process.execPath,backoffMs:0,evidenceDirectory:join(dir,'evidence')});
  expect(rows.map((r:any)=>r.exitCode)).toEqual([1,1,0]);expect(readFileSync(join(dir,'count'),'utf8')).toBe('3');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
it('R47 compilation failures and persistent throttling remain failed, never waived',async()=>{
 // @ts-expect-error Node-only JavaScript QA helper, outside product runtime
 const {runGradle}=await import('../tools/qa/r47/gradle-retry.mjs');
 const dir=mkdtempSync(join(tmpdir(),'railway-gradle-'));
 try{
  const evidenceDirectory=join(dir,'evidence');writeFileSync(join(dir,'build.cjs'),`console.error('Compilation failed');process.exit(1);`);
  await expect(runGradle(['build.cjs'],dir,{command:process.execPath,backoffMs:0,evidenceDirectory})).rejects.toThrow('Gradle failed');
  expect(JSON.parse(readFileSync(join(evidenceDirectory,'gradle-attempts.json'),'utf8'))).toHaveLength(1);
  writeFileSync(join(dir,'build.cjs'),`console.error('Could not GET dependency. Received status code 429 from server: Too Many Requests');process.exit(1);`);
  await expect(runGradle(['build.cjs'],dir,{command:process.execPath,backoffMs:0,evidenceDirectory})).rejects.toThrow('bounded HTTP 429');
  expect(JSON.parse(readFileSync(join(evidenceDirectory,'gradle-attempts.json'),'utf8'))).toHaveLength(3);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
