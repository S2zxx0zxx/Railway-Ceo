# RC-27: sale-date depreciation and carrying value
New private companies lock sale-date-valuation-v1 in the saved scenario.
At sale the reducer uses the same cumulative straight-line calculation as
the disposal posting, including the final interval since the last recognized
depreciation. It applies the existing game recovery rate to that carrying
value with integer paise rounding. Old scenarios keep their original
last-posted basis. No change to acquisition prices or starter assets.

Review and commit both use the existing authority and the owning yard,
route assignment and no-active-job checks. The review distinguishes
book value, incremental noncash depreciation, proceeds and gain/loss.
The result only projects the existing disposal receipt; the journal posts once.

Focused evidence: 39 tests and both TypeScript configurations, including
old/new policy comparisons on actual private authority, exclusive owned
sale, cash and balance-sheet reconciliation, reload and duplicate rejection.
This does not establish a real market price or close final integrated acceptance.
