export const PRIVATE_MARKET_VALUATION='private-stock-operating-valuation-v1' as const;

/** Trading never changes this signal. Use only the journal's operating margin. */
export function privateOperatingMultiplier(baseBps:number,minBps:number,maxBps:number,marginMinor:string,assetsMinor:string){
 const assets=BigInt(assetsMinor),margin=BigInt(marginMinor);
 const raw=assets>0n?margin*10000n/assets:0n;
 const tilt=raw < -1500n ? -1500n : raw > 1500n ? 1500n : raw;
 return Math.max(minBps,Math.min(maxBps,baseBps+Number(tilt)));
}
