import {describe,expect,it} from 'vitest';
import {ACTIVE_COMPANY_PROFILE_KEY, COMPANY_PROFILES, companyRuleRows, decodePrivateBuildIdentity, isolatedCompanyChoice, otherCompanyProfile,readCompanyProfile} from '../private-play/company-build-rules';
import {NEW_PRIVATE_COMPANY_POLICY} from '../private-play/new-company-policy';
import type {IndianScenarioChoice} from '../src/rail/guest/private-indian-scenarios';

const original:IndianScenarioChoice=Object.freeze({companyName:'Original company',difficulty:'easy',baseStationId:'s-hwh',starterModelId:'rc-dp-01',seed:27});
describe('private company rules and namespace isolation',()=>{
 it('classifies versions without backfilling legacy defaults',()=>{
  const before={...original};
  const rows=companyRuleRows(original);
  expect(rows.length).toBe(Object.keys(NEW_PRIVATE_COMPANY_POLICY).length);
  expect(rows.every(r=>r.saved===null&&!r.matches)).toBe(true);
  expect(original).toEqual(before);
  expect(companyRuleRows({...original,...NEW_PRIVATE_COMPANY_POLICY}).every(r=>r.matches)).toBe(true);
 });
 it('never aliases or rewrites the legacy save namespace',()=>{
  const a=COMPANY_PROFILES.original,b=COMPANY_PROFILES['current-rules'];
  expect(a.database).toBe('railway-private-india-v1');
  expect(a.choiceKey).toBe('railway_private_choice_v1');
  expect(new Set([a.database,b.database]).size).toBe(2);
  expect(new Set([a.choiceKey,b.choiceKey,ACTIVE_COMPANY_PROFILE_KEY]).size).toBe(3);
  expect(readCompanyProfile(null)).toBe('original');
  expect(readCompanyProfile(b.database)).toBe('original');
  expect(readCompanyProfile('current-rules')).toBe('current-rules');
  expect(otherCompanyProfile(otherCompanyProfile('original'))).toBe('original');
 });
 it('makes a fresh current-rules recipe but copies no legacy state or markers',()=>{
  const before=JSON.stringify(original);
  const created=isolatedCompanyChoice(original,' Current profile ');
  expect(created).toMatchObject({...NEW_PRIVATE_COMPANY_POLICY,companyName:'Current profile',seed:27,baseStationId:'s-hwh',difficulty:'easy',starterModelId:'rc-dp-01'});
  expect(Object.keys(created).sort()).toEqual([...Object.keys(NEW_PRIVATE_COMPANY_POLICY),'companyName','country','difficulty','baseStationId','starterModelId','seed'].sort());
  expect(JSON.stringify(original)).toBe(before);
  for(const invalid of ['','  ','Original Company','x'.repeat(41)])expect(()=>isolatedCompanyChoice(original,invalid)).toThrow();
 });
 it('rejects non-private and missing or malformed build identities',()=>{
  const metadata={buildId:'private-play-v6',privatePlay:true,appId:'com.railwayceo.v5.play',sourceCommit:'b'.repeat(40)};
  expect(decodePrivateBuildIdentity(metadata)).toEqual({buildId:'private-play-v6',sourceCommit:'b'.repeat(40)});
  for(const invalid of [null,{}, {...metadata,privatePlay:false},{...metadata,sourceCommit:'main'},{...metadata,appId:'other.app'}])
    expect(()=>decodePrivateBuildIdentity(invalid)).toThrow();
 });
});
