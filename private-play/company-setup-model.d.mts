import type { IndianHubId } from '../src/rail/guest/private-indian-scenarios';
export const STATIONS: readonly Readonly<{label:string;id:IndianHubId|null;detail?:string}>[];
export const SUGGESTED_NAMES: readonly string[];
export const SUPPORTED_COUNTRY: 'IN';
export function nextSuggestion<T>(options:readonly [T,...T[]] | readonly T[],current:T): T | undefined;
export function canContinue(name:unknown,country:unknown,stationId:unknown,difficulty:unknown):boolean;
export function startupEntry(presence:unknown,savedChoice:unknown):'create'|'resume'|'recovery';
