import type {Management} from '../src/rail/map/projection';
type Row=Management['rows'][number];
type Template=Management['templates'][number];
export type TrainBucket='enroute'|'station'|'yarded'|'pending';
export type ServiceKind='passenger'|'freight';
export function trainBucket(state:string):TrainBucket;
export function fleetBucket(row:Row):TrainBucket;
export function inServiceAtStation(row:Row):boolean;
export function serviceDestinations(row:Row|undefined,templates:Management['templates'],kind:ServiceKind):Template[];
export function passengerDestinations(row:Row|undefined,templates:Management['templates']):Template[];
export function destinationChoices(templates:readonly Template[]):Map<string,Template>;
export function sharedDestinationPath(variants:readonly Template[]):Template|undefined;
export function percentStock(stock:Management['inventory'][number]|undefined):number|null;
export function tutorialStep(trips:Management['trips']):'create'|'travel'|'done';
export function stationBookingLabels(template:Template):string[];
export function listedServiceChoices(templates:readonly Template[]):{template:Template;label:string;detail:string}[];

export function suggestPlayableRoute(templates:readonly Template[],simulationRate:number|undefined):Template|undefined;
