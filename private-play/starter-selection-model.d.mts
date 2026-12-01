import type { IndianStarterModelId } from '../src/rail/guest/private-indian-scenarios';
export const STARTER_ORDER: readonly IndianStarterModelId[];
export type StarterTarget = Readonly<{maxSpeedKmh:number;power:number;powerUnit:string;rangeKm:number;consumption:number;consumptionUnit:string;capacity:number;constructed:number;pantograph:string}>;
export const STARTER_TARGETS: Readonly<Record<IndianStarterModelId,StarterTarget>>;
export function nextStarter(index:number,direction:-1|1):number;
export function isStarter(id:unknown):id is IndianStarterModelId;
