# RC-39: active private campaigns and replacement economics

Status: scoped gameplay calibration and reproducible active evidence. This is
not the final RC-39/40 or industrial acceptance. All values are fictional game
settings and results, not measured rail economics.

## Finding and adjustment

The first active annual run of the private v2 default had Easy diesel accounting
profit of **−368,196,787 paise** despite positive cash, while the test required
both metrics to be positive. Early grant payouts and loan-free operations did
not establish the ability to cover replacement costs. Its 90-day revenue was
457,565,604 paise and its 90-day accounting profit was −70,830,849 paise.
Comparing the accumulated loss to annual revenue on the observed run rate,
roughly 20% additional booked revenue was needed just to break even. The new
Easy player fare reference and cap are increased by 30% to provide room for the
existing demand/condition/season bounds and a replacement margin.
This changes the Easy base from 2,500 to 3,250 paise, per-km rate from 130 to
169 paise, and cap from 240,000 to 312,000 paise. Paid quote and settlement
still use the same selected locked rate, not a cash grant or a manual posting.

Only new private companies get the v3 recipe. The version decoder still
supports v1/v2 and markerless saves, without applying any retrospective
price change. Realism passenger terms, freight start tariffs and lot rules,
operating taxes, depreciation, reserve obligations, opening funds, starter
count, and manual route fares are not changed by the v3 recipe.

## Reproduce

```sh
RAILWAY_CAMPAIGN_EVIDENCE=/absolute/path/new-campaign-evidence.ndjson npx vitest run \
  tests/railway-rc11-20-active-passenger-campaign.test.ts \
  tests/railway-rc19-active-freight-campaign.test.ts
```

Use a fresh path. `Verify game` captures the test checkout and attaches raw
rows even on failure; rows contain recipe and reopened snapshot hashes.
The passenger campaigns use deterministic start options, actual paid
departures and energy purchases, scheduled maintenance and immutable revenue
settlement; both assert no debt, positive 365-day cash and accounting profit,
double-entry conservation, and exact reopening. The freight campaign has a
separate startup-credit demonstration and an explicitly funded full-circuit
simulation. Its 365-day negative full-cost result is not a PASS for freight
sustainability. Production timetable, booked mass, shared grid and all cargo
enterprise variants require separate consolidated acceptance.

## Local measured evidence

Initial v3 runtime validation: 4 campaign tests passed in 208.49 seconds. Both TypeScript configurations and 31 focused pricing and preserved-route tests passed separately. GitHub will capture source-pinned rows in its own run.

| Campaign | Day | Closed trips | Cash (paise) | Accounting profit (paise) | Outstanding debt (paise) |
|---|---:|---:|---:|---:|---:|
| easy | 1 | 1 | 120718594 | 8040748 | 0 |
| easy | 7 | 3 | 130370665 | 15092230 | 0 |
| easy | 30 | 9 | 187078995 | 24385697 | 0 |
| easy | 90 | 26 | 357572225 | 62259963 | 0 |
| easy | 365 | 105 | 789904456 | 174000374 | 0 |
| funded-electric-freight | 1 | 1 | 2481364113 | 11325221 | 0 |
| funded-electric-freight | 7 | 4 | 2600182364 | 54409743 | 0 |
| funded-electric-freight | 30 | 8 | 2692313224 | 76562704 | 0 |
| funded-electric-freight | 90 | 16 | 2745110932 | 57960412 | 0 |
| funded-electric-freight | 365 | 52 | 2893067250 | -115383270 | 0 |
| realism | 1 | 1 | 140133703 | 5702642 | 0 |
| realism | 7 | 2 | 151668078 | 5036955 | 0 |
| realism | 30 | 9 | 251820630 | 77341082 | 0 |
| realism | 90 | 26 | 452106382 | 227158703 | 0 |
| realism | 365 | 104 | 1310060530 | 904617542 | 0 |
