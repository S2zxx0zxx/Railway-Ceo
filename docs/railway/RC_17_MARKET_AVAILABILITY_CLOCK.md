# RC-17: market availability uses the authoritative game clock

Before this change, if a fuel lock or a consultant expired between spot-price ticks or purchases, the finance read model still reported it active against the last market journal timestamp. The command gateway already advanced its candidate market to the authoritative simulation time and enforced expiry, so the displayed status and accepted command could disagree.

Market availability now projects from the saved market at the current authoritative simulation second. It shares exclusive expiry rules with market replay and the procurement gate. The finance and private energy screens consume the projection instead of recomputing the countdown or guessing from another clock. `availabilityAsOfSimS` records the read-side timestamp; `simTimeS` remains the last recorded market event. Prices, RNG, price history, inventory, commitments and locked price bases are not recomputed. No events, journal writes, financial terms, saved configuration or existing save/receipt identity change.

Private V6 regressions exercised the actual company finance authority: register a short lock, advance between spot ticks, reload a serialized state, observe no drawable quantity at expiry, and reject the matching draw without a write. A consultant hired one second after a day boundary loses its benefit at the exact expiry second; the resulting contract retains the preexisting base discount. Both assertions failed against the previous implementation before the fix.

RC-17 remains partial: regional supply/demand, acceptance of calibration, and the existing market tick budget are unchanged. These tests do not validate external energy prices or licensed data.
