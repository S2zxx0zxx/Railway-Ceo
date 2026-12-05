import { PRIVATE_REGIONAL_MARKET_REVISION, PRIVATE_REGIONAL_DELIVERY_REVISION, PRIVATE_COMPACT_ENERGY_REVISION } from '../src/rail/guest/private-indian-scenarios';

export interface PrivateMarketChoice {
  marketPolicy?: typeof PRIVATE_REGIONAL_MARKET_REVISION | typeof PRIVATE_REGIONAL_DELIVERY_REVISION | typeof PRIVATE_COMPACT_ENERGY_REVISION;
}

/** Applied only to createCompany, never when decoding a previous choice. */
export const NEW_PRIVATE_MARKET_CHOICE = Object.freeze({marketPolicy:PRIVATE_REGIONAL_DELIVERY_REVISION});

export const COMPACT_PRIVATE_MARKET_CHOICE = Object.freeze({marketPolicy:PRIVATE_COMPACT_ENERGY_REVISION});

export function decodeStoredMarketPolicy(raw: unknown): PrivateMarketChoice {
  if(raw===undefined)return {};
  if(raw===PRIVATE_REGIONAL_MARKET_REVISION)return {marketPolicy:raw};
  if(raw===PRIVATE_REGIONAL_DELIVERY_REVISION)return NEW_PRIVATE_MARKET_CHOICE;
  if(raw===PRIVATE_COMPACT_ENERGY_REVISION)return COMPACT_PRIVATE_MARKET_CHOICE;
  throw new TypeError('Unsupported private market revision');
}
