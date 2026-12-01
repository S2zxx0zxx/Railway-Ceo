import type { IndianHubId } from '../src/rail/guest/private-indian-scenarios';
export const STATIONS: readonly Readonly<{label:string;id:IndianHubId|null;detail?:string}>[];
export const SUGGESTED_NAMES: readonly string[];
export function canContinue(name:unknown,stationId:unknown,difficulty:unknown):boolean;
export function startupEntry(presence:unknown,savedChoice:unknown):'create'|'resume'|'recovery';
