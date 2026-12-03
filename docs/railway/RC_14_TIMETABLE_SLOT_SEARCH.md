# RC-14: recurring cadence slot search

The service pattern is a single explicit simulation-time anchor and interval.
For an inclusive requested departure window, evaluate
`anchor + ceil((max(anchor, earliest) - anchor) / interval) * interval` and
successive cadence points in increasing order. Integer arithmetic uses BigInt
until a horizon check guarantees the departure can be represented by the
existing simulation clock.

Each probe queries the canonical movement allocator on one fixed authenticated
snapshot; track and node occupancy, lane assignment, and grouped fractional
visits remain governed by that allocator. Failed probes never change the
world, reserve a lane or create an accounting entry. An explicit work limit
returns the next **unprobed** cadence slot, distinct from a search that has
exhausted the window. The returned departure is not a hold; the current
snapshot must pass the ordinary authority and reservation validation when
booking it.

Synthetic test: a second train opposing an existing reservation [10,120)
requires 12 probes over a 10-second cadence. At 120, the slot is admitted by
the existing half-open allocator; it is booked through the same authoritative
scheduler and selects the same slot after reopening the snapshot. The movement
authority exposes `previewTimetableReservation` and `reserveTimetabled`, each
requiring the expected checksum of the authenticated snapshot. They refuse
stale revisions, overdue movement messages and search windows starting in the
past. The search also bounds the number of resource visits probed. A failure
does not return a changed snapshot. This checksum is a snapshot comparison,
not a replacement for the app persistence layer's atomic CAS.
This is not real railway headway, a published schedule, automatic repeating
dispatch, disruption or fairness across companies; no such production data
or policy was inferred. The current private-play dispatch remains immediate
unless its authoritative runtime is wired to consume the recurring policy.
The existing dispatch reducer binds quotes, bookings, cash/energy and duty to
its current authority instant; routing a future movement through that command
as if it departed at once would not reserve future cash and crew correctly.

## Commercial departure eligibility

Trusted dispatch templates may set a recurring policy
`timetable: {anchorSimS, intervalS, openDurationS}`. Before the initial epoch,
dispatch is closed. Thereafter it is open iff
`(simTimeS - anchorSimS) mod intervalS < openDurationS`. Inputs are integral
simulation seconds, and an opening beyond the supported clock is undefined
(`null`), never an unsafe number.

The R34 reducer enforces the window on actual commercial execution and
validates it again when reopening a dispatch receipt. This gate does not
grant track, train, staffing or cash access: the same authoritative
reservation and economy paths must all succeed. Quote preview remains
possible ahead of a window. The availability query and management projection
show the present state and next opening; a projected next opening is not a
promise that track or company resources will be free then.

Absent a policy, config digests, presentation, save formats and dispatch
semantics are unchanged. Existing saves are not silently migrated to a different
template configuration. Private-play default templates do not turn on this
option: there is no shipped next-window wait UX or calibrated default cadence.
This implements launch *during* a permitted window, not unattended future
commercial booking or full real railway headway/dwell/disruption logic.
