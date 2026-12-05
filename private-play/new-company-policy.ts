import {PLAYABLE_NETWORK_REVISION} from '../src/rail/guest/playable-network';
import {PRIVATE_LONG_SAVE} from '../src/rail/offline/private-save-profile';
import {PRIVATE_PAID_MISSIONS} from '../src/rail/progression/paid-missions';
import {PRIVATE_FLEET_PROGRESS} from '../src/rail/progression/fleet-progress';
import {PRIVATE_CAPEX_INDEX} from '../src/rail/economy/region-index';
import {PRIVATE_MARKET_VALUATION} from '../src/rail/economy/private-market-valuation';
import {PRIVATE_GAME_IPO,DIVIDEND_POLICY} from '../src/rail/economy/equity';
import {PRIVATE_WEAR_LINER} from '../src/rail/economy/reliability-refit';
import {PRIVATE_CREW_REST_REVISION,PRIVATE_DYNAMIC_SUPPLIER_REVISION,PRIVATE_INDUSTRY_REVISION,PRIVATE_SEGMENT_PAYLOAD_REVISION,PRIVATE_MIXED_FREIGHT_REVISION} from '../src/rail/guest/private-indian-scenarios';
import { BOOKING_LOAD_WEAR, LOCKED_PAID_REFUNDS, SALE_DATE_VALUATION, PRIVATE_FUTURE_RESERVATION, PRIVATE_FEEDER_STORAGE, PRIVATE_FAIR_TIMETABLE } from '../src/rail/dispatch';
import {NEW_PRIVATE_MARKET_CHOICE} from './market-start-policy';
import {PRIVATE_FULL_COST_FARE_REVISION} from '../src/rail/guest/private-fare-policy';
import {PRIVATE_LOADED_TRACTION_REVISION} from '../src/rail/guest/private-traction-policy';
import {PRIVATE_PASSENGER_DEMAND_REVISION} from '../src/rail/guest/private-passenger-gravity';
import {PRIVATE_FREIGHT_COHORT_REVISION,PRIVATE_FREIGHT_RETURN_REVISION,PRIVATE_SHARED_FREIGHT_LOAD_REVISION,PRIVATE_WAGON_LOADING_REVISION} from '../src/rail/guest/private-freight-load-policy';

/** Only creation uses these defaults. Reopening uses the persisted recipe. */
export const NEW_PRIVATE_COMPANY_POLICY=Object.freeze({
 ...NEW_PRIVATE_MARKET_CHOICE,playableNetworkRevision:PLAYABLE_NETWORK_REVISION,economyStart:'starter-v2',
 freightLoadRevision:PRIVATE_SHARED_FREIGHT_LOAD_REVISION,freightCohortRevision:PRIVATE_FREIGHT_COHORT_REVISION,
 freightReturnRevision:PRIVATE_FREIGHT_RETURN_REVISION,tractionRevision:PRIVATE_LOADED_TRACTION_REVISION,
 longSaveRevision:PRIVATE_LONG_SAVE,
 paidMissionsRevision:PRIVATE_PAID_MISSIONS,
 fleetProgressRevision:PRIVATE_FLEET_PROGRESS,
 capexIndexRevision:PRIVATE_CAPEX_INDEX,
 dividendRevision:DIVIDEND_POLICY,
 stockValuationRevision:PRIVATE_MARKET_VALUATION,
 ipoRevision:PRIVATE_GAME_IPO.policyId,
 saleValuationRevision:SALE_DATE_VALUATION,
 wearLinerRevision:PRIVATE_WEAR_LINER.id,
 loadWearRevision:BOOKING_LOAD_WEAR,
 crewRestRevision:PRIVATE_CREW_REST_REVISION,
 passengerRefundRevision:LOCKED_PAID_REFUNDS,
 commercialReservationRevision:PRIVATE_FUTURE_RESERVATION,
 fairTimetableRevision:PRIVATE_FAIR_TIMETABLE,
 feederRevision:PRIVATE_FEEDER_STORAGE,
 wagonLoadingRevision:PRIVATE_WAGON_LOADING_REVISION,
 supplierImportRevision:PRIVATE_DYNAMIC_SUPPLIER_REVISION,
 industryRevision:PRIVATE_INDUSTRY_REVISION,
 segmentPayloadRevision:PRIVATE_SEGMENT_PAYLOAD_REVISION,
 mixedFreightRevision:PRIVATE_MIXED_FREIGHT_REVISION,
 farePolicyRevision:PRIVATE_FULL_COST_FARE_REVISION,passengerDemandRevision:PRIVATE_PASSENGER_DEMAND_REVISION,
} as const);
