import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const expected={"schemaVersion":1,"disposition":"DISABLED_NO_AUTHORIZATION","services":{"advertising":false,"rewardedAds":false,"billing":false,"realMoneyPurchases":false,"onlineAccounts":false,"onlineAlliances":false,"liveRankings":false,"analytics":false,"trackingConsent":false},"activationRequiresSeparateReview":true,"guestOnly":true,"gameplayData":"local-device","saveProtection":"authenticated-not-encrypted","recovery":"same-installation-latest-head","export":"explicit-user-action","hostingMetadata":"possible","releasePrivacyApproval":"PENDING","physicalDeviceApproval":"PENDING"};
export async function stageDisabledScope(out){
 const raw=await readFile('src/rail/optional/release-scope.json','utf8'),scope=JSON.parse(raw);assert.deepEqual(scope,expected,'Optional service activation or privacy scope changed without review');
 const lock=JSON.parse(await readFile('package-lock.json','utf8')),pkg=JSON.parse(await readFile('package.json','utf8')),review=JSON.parse(await readFile('docs/railway/R48_OPTIONAL_SCOPE.json','utf8'));
 assert.deepEqual(pkg.dependencies,lock.packages[''].dependencies);
 const runtime=Object.entries(lock.packages).filter(([k,v])=>k&&!v.dev).map(([path,v])=>({path,version:v.version,license:v.license})).sort((a,b)=>a.path.localeCompare(b.path));assert.deepEqual(runtime,review.runtimePackages,'Optional scope runtime dependency change requires review');
 const forbidden=/(?:google-mobile-ads|play-services-ads|billingclient|firebase-analytics|facebook-android-sdk|revenuecat|appsflyer|adjust-sdk|onesignal|stripe|razorpay|admob)/i;assert.ok(!Object.keys(lock.packages).some(k=>forbidden.test(k)),'Unapproved optional-service SDK');
 const canonical=JSON.stringify(scope);await writeFile(join(out,'release-scope.json'),canonical);await writeFile(join(out,'release-scope-evidence.json'),JSON.stringify({schemaVersion:1,scopeSha256:createHash('sha256').update(canonical).digest('hex'),runtimePackages:runtime,productionPrivacyApproved:false,limitations:'Build policy and dependency inventory only; not a network or final store compliance proof.'}));console.log('C38 disabled scope: 9/9 disabled; '+runtime.length+' pinned runtime dependencies');
}
