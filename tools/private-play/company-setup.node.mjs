import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATIONS,canContinue,startupEntry } from '../../private-play/company-setup-model.mjs';
test('reference station order is exact, unsupported names cannot be committed',()=>{
  assert.deepEqual(STATIONS.map(x=>x.label),['Delhi','New Delhi','Kolkata','Karol Bagh','Mumbai','Chennai','Malkajgiri','Siliguri','Hyderabad','Ahmedabad']);
  assert.deepEqual(STATIONS.filter(x=>x.id).map(x=>x.id),['s-ndls','s-hwh','s-csmt']);
  for(const s of STATIONS.filter(x=>!x.id))assert.equal(canContinue('Test',s.id,'easy'),false);
});
test('form requires name, genuine starting hub and explicit difficulty',()=>{
  for(const id of ['s-ndls','s-hwh','s-csmt'])for(const mode of ['easy','realism'])assert.equal(canContinue('Railway Co',id,mode),true);
  for(const input of [[' ','s-hwh','easy'],['A'.repeat(41),'s-hwh','easy'],['Test','','easy'],['Test','s-sbc','easy'],['Test','s-hwh',''],['Test','fake','realism']])assert.equal(canContinue(...input),false);
});
test('only absent durable save enters creation; complete save with configuration resumes',()=>{
  assert.equal(startupEntry('absent',null),'create');assert.equal(startupEntry('absent',{}),'create');
  assert.equal(startupEntry('present',{}),'resume');assert.equal(startupEntry('present',null),'recovery');
  for(const presence of ['incomplete','error',undefined])assert.equal(startupEntry(presence,{}),'recovery');
});
