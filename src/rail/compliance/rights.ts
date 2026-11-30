// C41: immutable build-owned clearance registry; not a player or remote flag.
import {object,id,sha256,text,version1,enumeration,list,distinct,booleanValue,refine} from '../../domain/validation';
import pinned from './release-rights.json';
const pending=enumeration(['PENDING_OWNER']);
const falseOnly=refine(booleanValue,v=>!v,'final release not approved');
const art=object({assetId:id,approvalId:id,sourceSha256:sha256,primarySha256:sha256,fallbackSha256:sha256,license:text(160),evidenceSha256:sha256});
const scenario=object({scenarioSha256:sha256,approvalId:id,graphSha256:sha256,regionId:id,evidenceSha256:sha256});
const region=object({manifestSha256:sha256,regionId:id,graphSha256:sha256,tilesSha256:sha256,sourceSha256:sha256,license:enumeration(['ODbL-1.0']),attribution:text(512),databaseOfferSha256:sha256,evidenceSha256:sha256,approvalId:id});
export const decodeReleaseRights=object({schemaVersion:version1,projectLicense:pending,brandApproval:pending,art:distinct(list(art,0,100),r=>r.assetId),scenarios:distinct(list(scenario,0,100),r=>r.scenarioSha256),regions:distinct(list(region,0,1024),r=>r.manifestSha256),productionAccepted:falseOnly});
export function requireRegionRights(manifestSha256:string,manifest:{syntheticOnly:boolean;regionId:string;graphSha256:string;tilesSha256:string;license:string;attribution:string}){
 if(manifest.syntheticOnly)return;
 const row=decodeReleaseRights(pinned).regions.find(x=>x.manifestSha256===manifestSha256);
 if(!row||row.regionId!==manifest.regionId||row.graphSha256!==manifest.graphSha256||row.tilesSha256!==manifest.tilesSha256||row.license!==manifest.license||row.attribution!==manifest.attribution||!row.attribution.includes('OpenStreetMap contributors'))throw Error('C41 real region redistribution clearance missing or mismatched');
}
