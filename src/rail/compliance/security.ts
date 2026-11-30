import {object,nullable,text,version1,enumeration,refine,booleanValue} from '../../domain/validation';
import pinned from './release-security.json';
const origin=(v:unknown,p?:string)=>{const s=text(240)(v,p),u=new URL(s);if(u.protocol!=='https:'||u.origin!==s||u.username||u.password)throw Error('C42 invalid HTTPS origin');return s;};
const no=refine(booleanValue,x=>!x,'release requires separate owner approval');
export const decodeSecurityPolicy=object({schemaVersion:version1,webOrigin:nullable(origin),nativeOrigin:nullable(origin),nativeAppId:nullable(text(160)),publisher:nullable(text(160)),privacyUrl:nullable(text(500)),privacyContact:nullable(text(160)),transfer:enumeration(['SAME_INSTALLATION_ONLY']),releaseApproved:no});
export function assertGuestOrigin(input:unknown,actual:string,native:boolean,appId?:string){const p=decodeSecurityPolicy(input);const expected=native?p.nativeOrigin:p.webOrigin;if(!expected||origin(actual)!==expected)throw Error('C42 approved isolated origin required');if(native&&(!p.nativeAppId||p.nativeAppId!==appId))throw Error('C42 native app identity mismatch');if(!p.publisher||!p.privacyUrl||!p.privacyContact)throw Error('C42 publisher privacy details pending');const u=new URL(p.privacyUrl);if(u.protocol!=='https:'||u.username||u.password)throw Error('C42 invalid privacy URL');}
export const SECURITY_POLICY=decodeSecurityPolicy(pinned);
