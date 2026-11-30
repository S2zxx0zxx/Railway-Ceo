// R48: compile-time release boundary. No user, save or remote flag can enable these services.
export const OPTIONAL_SERVICES=Object.freeze({
 advertising:false,rewardedAds:false,billing:false,realMoneyPurchases:false,onlineAccounts:false,
 onlineAlliances:false,liveRankings:false,analytics:false,trackingConsent:false,
} as const);
export const OPTIONAL_SERVICE_REASON='Not enabled in the offline railway scope.';
export type OptionalService=keyof typeof OPTIONAL_SERVICES;
export function optionalServiceEnabled(service:unknown):false{
 if(typeof service!=='string'||!Object.hasOwn(OPTIONAL_SERVICES,service))throw Error('Unknown optional service');
 return false;
}
// Deliberately no SDK, callback handler, consent collection, reward or payment API.

// C38: every flag must remain false. Unknown keys and caller-supplied opt-ins fail closed.
import scope from './release-scope.json';
import {object,enumeration,version1,refine,booleanValue} from '../../domain/validation';
const no=refine(booleanValue,v=>v===false,'optional activation requires separate reviewed implementation');
const yes=refine(booleanValue,v=>v===true,'required offline scope');
const decoder=object({schemaVersion:version1,disposition:enumeration(['DISABLED_NO_AUTHORIZATION']),services:object({advertising:no,rewardedAds:no,billing:no,realMoneyPurchases:no,onlineAccounts:no,onlineAlliances:no,liveRankings:no,analytics:no,trackingConsent:no}),activationRequiresSeparateReview:yes,guestOnly:yes,gameplayData:enumeration(['local-device']),saveProtection:enumeration(['authenticated-not-encrypted']),recovery:enumeration(['same-installation-latest-head']),export:enumeration(['explicit-user-action']),hostingMetadata:enumeration(['possible']),releasePrivacyApproval:enumeration(['PENDING']),physicalDeviceApproval:enumeration(['PENDING'])});
export function validateDisabledReleaseScope(input:unknown){const p=decoder(input);return Object.freeze({...p,services:Object.freeze(p.services)});}
export const DISABLED_RELEASE_SCOPE=validateDisabledReleaseScope(scope);
export const LOCAL_PRIVACY_DISCLOSURE=Object.freeze({storage:'Game progress is stored on this device. Saves are authenticated, not encrypted.',recovery:'Recovery is restricted to the same installation and latest trusted save. Cross-device recovery is not enabled.',export:'Recovery files contain simulated company history. Export and OS sharing occur only on your explicit action.',deletion:'Clearing app or site data removes the local key and saves. Exported copies remain in the destination you selected.',hosting:'Web hosting may receive normal connection metadata. No remote account or gameplay tracking is configured.',release:'Final publisher privacy contact, hosting declarations and physical-device review remain pending.'});
