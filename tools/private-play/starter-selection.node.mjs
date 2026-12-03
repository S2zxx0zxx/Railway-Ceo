import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {STARTER_ORDER,STARTER_TARGETS,nextStarter,isStarter} from '../../private-play/starter-selection-model.mjs';
import {STARTER_ARTWORK,verifyStarterAssets} from './starter-assets.mjs';
test('exact two starter IDs, bounded navigation and invalid model rejection',()=>{
 assert.deepEqual(STARTER_ORDER,['rc-dp-01','rc-ep-01']);assert.equal(nextStarter(0,-1),0);assert.equal(nextStarter(0,1),1);assert.equal(nextStarter(1,1),1);assert.equal(nextStarter(1,-1),0);
 for(const x of ['rc-dl-01','',null,undefined])assert.equal(isStarter(x),false);
 for(const x of [-1,2,NaN])assert.throws(()=>nextStarter(x,1));
});
test('reference target values retained without modifying legacy simulation catalogue',()=>{
 assert.deepEqual(STARTER_TARGETS['rc-dp-01'],{maxSpeedKmh:75,power:500,powerUnit:'bhp',rangeKm:350,consumption:7.5,consumptionUnit:'liter/km',capacity:450,constructed:1966,pantograph:'None'});
 assert.deepEqual(STARTER_TARGETS['rc-ep-01'],{maxSpeedKmh:160,power:2500,powerUnit:'kW',rangeKm:660,consumption:49.5,consumptionUnit:'kWh/km',capacity:350,constructed:2008,pantograph:'Single arm'});
});
test('private cutout validation fails closed on absent or changed assets',async()=>{
 assert.equal(Object.values(STARTER_ARTWORK).reduce((sum,x)=>sum+x.bytes,0),118190);
 const p=await mkdtemp(join(tmpdir(),'rc-starter-'));try{await assert.rejects(verifyStarterAssets(p),/Missing/);await mkdir(join(p,'branding'));await writeFile(join(p,'branding','starter-diesel.webp'),'bad');await assert.rejects(verifyStarterAssets(p),/identity mismatch/);}finally{await rm(p,{recursive:true,force:true});}
});
test('old temporary selection removed and exact selected model passed to existing creation path',async()=>{
 const s=await readFile(new URL('../../private-play/main.tsx',import.meta.url),'utf8');
 assert.match(s,/onSelect=\{id=>void createCompany\(id\)\}/);assert.match(s,/starterModelId:starter/);assert.match(s,/createLock\.current/);assert.match(s,/hasRailwaySaveRecords\(DB_NAME\)/);assert.doesNotMatch(s,/className="rc-starter"/);
});
