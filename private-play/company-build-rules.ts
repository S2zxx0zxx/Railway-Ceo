import type {IndianScenarioChoice} from '../src/rail/guest/private-indian-scenarios';
import {NEW_PRIVATE_COMPANY_POLICY} from './new-company-policy';

export const COMPANY_PROFILES=Object.freeze({
 original:{database:'railway-private-india-v1',choiceKey:'railway_private_choice_v1'},
 'current-rules':{database:'railway-private-india-current-rules-v1',choiceKey:'railway_private_choice_current_rules_v1'},
} as const);
export const ACTIVE_COMPANY_PROFILE_KEY='railway_private_active_profile_v1';
export type CompanyProfile=keyof typeof COMPANY_PROFILES;
export const readCompanyProfile=(value:string|null):CompanyProfile=>value==='current-rules'?'current-rules':'original';
export const otherCompanyProfile=(slot:CompanyProfile):CompanyProfile=>slot==='original'?'current-rules':'original';

const ruleLabels={
 playableNetworkRevision:'Playable track and journey pacing',marketPolicy:'Regional energy rules',economyStart:'Current opening economy',
 freightLoadRevision:'Booked freight loads',freightCohortRevision:'Freight demand cohorts',freightReturnRevision:'Freight return loads',
 tractionRevision:'Motion and loaded traction',longSaveRevision:'Extended save history',paidMissionsRevision:'Paid mission rewards',
 fleetProgressRevision:'Earned fleet expansion',capexIndexRevision:'Regional capital index',dividendRevision:'Dividends',
 stockValuationRevision:'Stock valuation',ipoRevision:'IPO eligibility',saleValuationRevision:'Sale-date valuation',
 wearLinerRevision:'Wear-liner refit',loadWearRevision:'Wear from booked loads',crewRestRevision:'Crew rest and duty',
 passengerRefundRevision:'Locked-price refunds',commercialReservationRevision:'Future dispatch reservations',fairTimetableRevision:'Fair recurring timetable',
 feederRevision:'Regenerative feeder storage',wagonLoadingRevision:'Rated wagon loading',supplierImportRevision:'Independent supplier calendars',
 industryRevision:'Industrial supply chain',segmentPayloadRevision:'Per-leg booked weight',mixedFreightRevision:'Separate mixed-freight wagon banks',
 farePolicyRevision:'Full-cost fares',passengerDemandRevision:'Regional passenger demand',
} satisfies Record<keyof typeof NEW_PRIVATE_COMPANY_POLICY,string>;
export function companyRuleRows(choice:Partial<IndianScenarioChoice>) {
 return (Object.keys(ruleLabels) as Array<keyof typeof ruleLabels>).map(key=>({
  key,label:ruleLabels[key],saved:choice[key]??null,current:NEW_PRIVATE_COMPANY_POLICY[key],
  matches:choice[key]===NEW_PRIVATE_COMPANY_POLICY[key],
 }));
}

export function isolatedCompanyChoice(original:IndianScenarioChoice,name:string) {
 const companyName=name.trim();
 if(!companyName||companyName.length>40)throw Error('Enter a separate company name of 1 to 40 characters.');
 if(companyName.toLocaleLowerCase('en-IN')===original.companyName.trim().toLocaleLowerCase('en-IN'))throw Error('Use a different name so you can tell the two saves apart.');
 // Never copy policy markers, financial state or history from the original.
 return {...NEW_PRIVATE_COMPANY_POLICY,companyName,country:'IN' as const,difficulty:original.difficulty,
  baseStationId:original.baseStationId,starterModelId:original.starterModelId,seed:original.seed??20261130};
}

export interface CompanyRulesControls {
 choice:IndianScenarioChoice;
 configurationSha256:string;
 slot:CompanyProfile;
 canCreateIsolated:boolean;
 hasAlternateProfile:boolean;
 onCreateIsolated:(name:string)=>Promise<void>;
 onSwitchProfile:()=>void;
}

export interface PrivateBuildIdentity {buildId:string;sourceCommit:string}
export function decodePrivateBuildIdentity(raw:unknown):PrivateBuildIdentity {
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid packaged build metadata.');
 const m=raw as Record<string,unknown>;
 if(m.privatePlay!==true||m.appId!=='com.railwayceo.v5.play'||typeof m.buildId!=='string'||!/^[a-z0-9-]{1,60}$/.test(m.buildId)
  ||typeof m.sourceCommit!=='string'||!/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(m.sourceCommit))throw Error('Packaged source identity unavailable.');
 return {buildId:m.buildId,sourceCommit:m.sourceCommit};
}
