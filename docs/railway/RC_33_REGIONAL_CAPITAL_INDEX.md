# RC-33: regional game capital-price index
A versioned exogenous 30-day simulation index uses four delivery hubs, a
bounded seasonal wave and small regional drift. Parameters are game
calibration, not CPI or railway price evidence. The index starts at 100% and
cannot exceed 120%. Acquisition and yard expansion use the same integer
ceiling for review, cash debit and asset basis. Preview requires a fresh
confirmed quote if the price changes. Historical capital receipts, route fares
and energy price locks are not rewritten. Old recipes stay nominal.
Tests compare old and new actual private yards and train purchases, reject a
stale cursor, verify booked price and reopen, and preserve starter cash.
Both TS checks and 70 focused tests pass. System-wide macro calibration and
active annual coverage remain consolidated acceptance work.
