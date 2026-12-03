# RC-22: rested crew assignment

The new private company recipe opts into a fictional minimum between
crew duties of 900 simulation seconds (Easy) or 1,800 (Realism), not a
statutory working-time rule. Existing save policies and fixed crew behavior
are unchanged. Both operations and dispatch lifecycle bind the exact rest
parameter; a configuration mismatch fails closed on reopen.

At quote/departure, the operations projection considers role, employment,
maximum continuous duty, existing reserved intervals and actually worked
intervals, with half-open windows. It selects the longest-rested eligible
employees and breaks ties by stable employee ID. The operations reducer
independently rejects insufficient rest (including explicitly assigned
future windows). Dispatch locks the selected IDs in the existing duty book;
the reservation index, cost estimator, actual terminal payroll and reopen
use that duty, not a re-run of the selection against newer history.
Regular and overtime rates continue to use exact integer paise; scheduled
overhead payroll remains independent of per-trip crew cost.

The private topology test runs three successive Mumbai–Pune journeys (and
return), validates pilot rotation, predicts and reads back actual paid
durations, checks forced insufficient-rest rejection without mutations, and
reopens the in-flight save. Both TypeScript checks and 42 focused runtime
checks passed. No real railway duty-hours compliance certification; whole
fleet contention and longer-run balance belong to final acceptance. No new
automatic future commercial timetable is claimed.
