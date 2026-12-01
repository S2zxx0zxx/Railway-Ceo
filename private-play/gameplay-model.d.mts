import type {Management} from '../src/rail/map/projection';
export type TrainBucket='enroute'|'station'|'yarded'|'pending';
export function trainBucket(state:string):TrainBucket;
export function passengerDestinations(row:Management['rows'][number]|undefined,templates:Management['templates']):Management['templates'][number][];
export function percentStock(stock:Management['inventory'][number]|undefined):number|null;
export function tutorialStep(trips:Management['trips']):'create'|'travel'|'done';
