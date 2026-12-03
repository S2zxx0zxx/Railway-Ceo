import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATIONS, SUGGESTED_NAMES, canContinue, nextSuggestion, startupEntry } from '../../private-play/company-setup-model.mjs';

test('reference order is preserved, and only real starting hubs can be submitted',()=>{
  assert.deepEqual(STATIONS.map(x=>x.label),['Delhi','New Delhi','Kolkata','Karol Bagh','Mumbai','Chennai','Malkajgiri','Siliguri','Hyderabad','Ahmedabad']);
  assert.deepEqual(STATIONS.filter(x=>x.id).map(x=>x.id),['s-ndls','s-hwh','s-csmt']);
  for(const s of STATIONS.filter(x=>!x.id))assert.equal(canContinue('Test','IN',s.id,'easy'),false);
});
test('form requires an entered name, explicit country, exact hub and explicit difficulty',()=>{
  for(const id of ['s-ndls','s-hwh','s-csmt'])for(const mode of ['easy','realism'])assert.equal(canContinue('Railway Co','IN',id,mode),true);
  for(const input of [[' ','IN','s-hwh','easy'],['A'.repeat(41),'IN','s-hwh','easy'],['Test','','s-hwh','easy'],['Test','GB','s-hwh','easy'],['Test','IN','','easy'],['Test','IN','s-sbc','easy'],['Test','IN','s-hwh',''],['Test','IN','fake','realism']])assert.equal(canContinue(...input),false);
});
test('both bulbs choose a different real value, with wraparound and no placeholders',()=>{
  const hubs=STATIONS.flatMap(s=>s.id?[s.id]:[]);
  for(const values of [SUGGESTED_NAMES,hubs]){
    assert.equal(nextSuggestion(values,''),values[0]);
    assert.equal(nextSuggestion(values,'Custom'),values[0]);
    for(let i=0;i<values.length;i++)assert.equal(nextSuggestion(values,values[i]),values[(i+1)%values.length]);
  }
});
test('only absent durable save enters creation; complete save with configuration resumes',()=>{
  assert.equal(startupEntry('absent',null),'create');assert.equal(startupEntry('absent',{}),'create');
  assert.equal(startupEntry('present',{}),'resume');assert.equal(startupEntry('present',null),'recovery');
  for(const presence of ['incomplete','error',undefined])assert.equal(startupEntry(presence,{}),'recovery');
});
