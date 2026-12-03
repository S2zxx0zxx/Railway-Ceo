# RC-31: executable fictional market price and actual liquidity

The new private stock valuation recipe binds the version in both dispatch
config and the saved stock book. It tilts the existing multiplier by the
realized seven-day operating margin divided by verified total assets, clipped
to ±1,500 basis points and the existing game bands. Shares trade at the
same integer paise result shown in review. Recent trades never enter the
signal: shifting NPC shares cannot drive a feedback loop or pay the company.
Older recipes retain their original multiplier.

The existing game screen distinguishes carrying book value, indicative market
value, executable price band, actual NPC float and buyer capacity. Review and
commit use identical authority, stale protection, seller holdings, buyer
budget and the existing conservation invariant. No founder funds enter the
NPC market, and proceeds go from buyer to seller rather than company cash.

Both TypeScript checks and 16 focused tests passed. A played private company
issued float, rejected a self-trade, transferred shares at the displayed
price without changing company cash or the price signal, then reopened the
same holdings. Final longer-horizon calibration remains open.
