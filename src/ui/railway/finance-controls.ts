/** Convert display units to exact integer storage units without floating-point rounding. */
export function parseFinanceQuantity(input:string, precision:2|3):string {
 const value=input.trim();
 const match=precision===2?/^(\d{1,18})(?:\.(\d{0,2}))?$/.exec(value):/^(\d{1,18})(?:\.(\d{0,3}))?$/.exec(value);
 if(!match)return '';
 const raw=BigInt(match[1])*10n**BigInt(precision)+BigInt((match[2]??'').padEnd(precision,'0'));
 return raw>0n?raw.toString():'';
}
export function displayFinanceQuantity(raw:string,precision:2|3):string{
 const n=BigInt(raw),scale=10n**BigInt(precision);
 const fraction=(n%scale).toString().padStart(precision,'0').replace(/0+$/,'');
 return (n/scale).toString()+(fraction?'.'+fraction:'');
}
