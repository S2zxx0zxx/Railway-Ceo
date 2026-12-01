import {describe,it,expect} from 'vitest';
import {OPTIONAL_SERVICES,optionalServiceEnabled,DISABLED_RELEASE_SCOPE,validateDisabledReleaseScope,LOCAL_PRIVACY_DISCLOSURE} from '../src/rail/optional';
describe('R48 disabled-only optional services',()=>{
 it('all nine switches are frozen false; no caller can opt in',()=>{
  expect(Object.keys(OPTIONAL_SERVICES)).toHaveLength(9);
  expect(Object.isFrozen(OPTIONAL_SERVICES)).toBe(true);
  for(const k of Object.keys(OPTIONAL_SERVICES))expect(optionalServiceEnabled(k)).toBe(false);
  expect(()=>Object.assign(OPTIONAL_SERVICES,{billing:true})).toThrow();
 });
 it('rejects unknown and prototype properties',()=>{
  for(const k of ['__proto__','constructor','toString','unknown',null,{},true])expect(()=>optionalServiceEnabled(k)).toThrow('Unknown optional service');
 });
});

it('C38 denies every attempted activation and unknown flag without mutating approved scope',()=>{for(const k of Object.keys(OPTIONAL_SERVICES)){expect(()=>validateDisabledReleaseScope({...DISABLED_RELEASE_SCOPE,services:{...OPTIONAL_SERVICES,[k]:true}})).toThrow();}expect(()=>validateDisabledReleaseScope({...DISABLED_RELEASE_SCOPE,services:{...OPTIONAL_SERVICES,other:false}})).toThrow();expect(()=>validateDisabledReleaseScope({...DISABLED_RELEASE_SCOPE,releasePrivacyApproval:'APPROVED'})).toThrow();expect(DISABLED_RELEASE_SCOPE.services).toEqual(OPTIONAL_SERVICES);expect(Object.isFrozen(DISABLED_RELEASE_SCOPE.services)).toBe(true);expect(LOCAL_PRIVACY_DISCLOSURE.storage).toContain('not encrypted');});
