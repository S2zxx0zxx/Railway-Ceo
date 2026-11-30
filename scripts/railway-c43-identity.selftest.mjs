import assert from 'node:assert/strict';import {test} from 'node:test';import {validateIdentity,preflight} from './railway-c43-identity.mjs';
const sample={schemaVersion:1,approvalId:'test-only',appId:'org.sample.railway',appName:'Sample railway',versionName:'1.0.0',versionCode:1,minSdk:26,targetSdk:36,compileSdk:36,bundletoolSha256:'a'.repeat(64),uploadCertificateSha256:'b'.repeat(64),releaseEvidenceSha256:'c'.repeat(64),iconSha256:'d'.repeat(64),iconBytes:100,scope:'UNSIGNED_ONLY',releaseApproved:false};
test('identity validates contract, never signs',()=>assert.deepEqual(validateIdentity(sample),sample));
test('reject QA identity, missing version, signing and unknown keys',()=>{for(const x of [{appId:'app.railway.qa.r47'},{versionCode:0},{scope:'SIGNED'},{releaseApproved:true},{extra:1}])assert.throws(()=>validateIdentity({...sample,...x}));});
test('unapproved current checkout fails closed before packaging',async()=>{await assert.rejects(preflight());});
