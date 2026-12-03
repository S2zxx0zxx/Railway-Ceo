import { PRIVATE_REGIONAL_MARKET_REVISION, PRIVATE_REGIONAL_DELIVERY_REVISION } from '../src/rail/guest/private-indian-scenarios';

export interface PrivateMarketChoice {
  marketPolicy?: typeof PRIVATE_REGIONAL_MARKET_REVISION | typeof PRIVATE_REGIONAL_DELIVERY_REVISION;
}

/** Applied only to createCompany, never when decoding a previous choice. */
export const NEW_PRIVATE_MARKET_CHOICE = Object.freeze({marketPolicy:PRIVATE_REGIONAL_DELIVERY_REVISION});

export function decodeStoredMarketPolicy(raw: unknown): PrivateMarketChoice {
  if(raw===undefined)return {};
  if(raw===PRIVATE_REGIONAL_MARKET_REVISION)return {marketPolicy:raw};
  if(raw===PRIVATE_REGIONAL_DELIVERY_REVISION)return NEW_PRIVATE_MARKET_CHOICE;
  throw new TypeError('Unsupported private market revision');
}
