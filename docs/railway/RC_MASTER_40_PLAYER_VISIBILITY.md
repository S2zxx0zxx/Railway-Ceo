# Railway CEO player-facing visibility acceptance

Baseline: previously verified merged `f06951615a1d0698797b280391416810ad2b1adf`. This is a player-surface inventory, not a replacement for the original RC contracts or proof of physical-device acceptance.

The former bottom Finance route opened a stock/marketing preview even though the live accounting screen was accessible under Company. The Finance route now opens the real saved ledger and its existing reviewed actions. The updated interface keeps the existing navigation and visual system; adds a direct Timetable with an Industry view; shows saved train telemetry, loads, holds and actual trip receipts; and shows actual packaged build and saved policy identity in Settings. No fake market or microtransaction controls are introduced.

**Control** means a player action reaches the runtime and uses reviewed, revision-checked commands where relevant. **Read** means a value is derived from saved authority, not locally invented. **System** means no player control is appropriate. This matrix identifies the actual code/UI path; an interaction screenshot is evidence only for the specific tested workflow.

| RC | Player path and scope | Remaining acceptance or intentional limit |
|---|---|---|
| 01 | Startup routes to the private game; Settings reads the packaged source commit. | The installed source on an unconnected phone cannot be inferred from the shared APK. |
| 02 | Settings compares stored scenario configuration and actual configured rules to current versions. | Version comparison does not imply gameplay eligibility or rewrite legacy rules. |
| 03 | Company setup selects station, starter and difficulty, with starting cash and starter shown in the game. | The latest company still starts with ₹10,00,000 and one train; no fund transfer into a separate save. |
| 04 | Shop/catalog and train drawer show the actual bound artwork and specifications. | Four reference images still need approved catalog model/spec/price and release-rights bindings. |
| 05 | Geographic backdrop displays source/scope attribution. | No approval for wider surveyed real track data inferred. |
| 06 | Map draws configured provisional connected corridors. | Does not certify the surveyed network. |
| 07 | Route picker and reviewed licences gate compatible locomotive, range and service. | Arbitrary real routes do not become playable without validated data. |
| 08 | Route review shows the canonical game route distance. | This is not a claim about a surveyed corridor. |
| 09 | Train details read sampled motion, current speed, progress and ETA; motion limits are executed by the simulation. | Real locomotive calibration remains separate. |
| 10 | Directional restrictions are applied automatically by the graph/runtime. | No live real-world temporary restriction feed claimed. |
| 11 | Live movement and booked load derive from the actual route and authoritative physical model. | No independently calibrated real-world braking claim. |
| 12 | Clock and offline catch-up drive the durable session; pending catch-up is shown. | Device background/process-death timing needs physical QA. |
| 13 | Map, train details, departures and reopened receipts use saved state, distinguishing expected and completed movement. | Physical UI parity needs phone testing. |
| 14 | Timetable shows runnable schedules, licensed directions, reserved departures, retries and reviewed stop/create actions. | The engine requires both licensed directions and compatible available stock; no fake schedule if unavailable. |
| 15 | Fuel opens live stocks and purchases; train details and receipts separate reserved diesel from actual consumption. | No real diesel calibration claim. |
| 16 | Spot opens live electricity stock and held energy; shared feeder and per-trip receipts show actual measurements/credits where configured. | Older unsupported saves do not invent a meter; real feeder calibration remains separate. |
| 17 | Fuel/Spot shows live regional landed prices, quotas, lead time, lock review and partial draw quantities. | Physical depot movement and real market calibration remain open. |
| 18 | Route and ticket review reads demand and availability from the real game. | Broad real passenger demand holdout remains open. |
| 19 | Timetable → Industry and freight route reviews show actual stock, valid circuits, booked loads and receipts. | Only configured services and rated wagon banks; no surveyed axle/industry data claimed. |
| 20 | Route review shows fare configuration, accepted quotes and bookings under saved rules. | Registered fares stay locked where the rule requires; no simulated control when disabled. |
| 21 | Route/receipt and ledger expose actual paid outcomes; eligible future reservations can be cancelled under review. | Refunding historical cases remains subject to the runtime's existing policy. |
| 22 | Company & finance → Staff shows workforce/payroll; supported actions follow role rules. | Train crew assignment is configured, not a freely editable UI setting. |
| 23 | Service → Servicing exposes wear, due status, owned yard availability and reviewed eligible servicing. | Actual long-duration depot workloads need broader testing. |
| 24 | Service → Modifications exposes the configured compatible wear liner and its reviewed cost for an eligible parked train. | Other refits have no disabled imitation control. |
| 25 | Trip receipt and Ledger read settlement contribution, costs and eligible credits. | Some charges are automatic instead of user-controlled. |
| 26 | Finance directly enters actual Summary and Ledger; displays paid, reserved, available and posted amounts. | No accounting preview substituted for real state. |
| 27 | Finance → Company and eligible Fleet/Yard sell review show valuation, carrying amounts and actual terms. | Approved real resale benchmarks remain open. |
| 28 | Finance → Bank shows original terms and allows only reviewed eligible borrowing/repayment. | Unsupported collateral actions are not offered. |
| 29 | Bank shows the saved credit basis and whether the scenario supports it. | Fictional rating, not a real credit assessment. |
| 30 | Finance → Company shows IPO thresholds and actual configured eligibility; eligible issuance uses reviewed commands. | Fresh companies correctly see reasons instead of being able to issue immediately. |
| 31 | Finance → Company shows the actual fictional stock view and reviewed eligible trades. | No real securities or exchange integration; posture depends on listing and counterparty availability. |
| 32 | Finance → Company exposes saved shareholder distribution capacity/history and the eligible reviewed declaration. | Eligibility and cash/earnings rules cannot be bypassed. |
| 33 | Shop reviewed offers show applicable indexed price; no fake editable inflation setting. | Broad calibration remains separate. |
| 34 | Setup difficulty, actual visible Company gates, and Shop enforce capacity/expansion limits. | A locked expansion is not an immediate unlock. |
| 35 | Checklist reads progress and claims valid earned rewards through a durable command. | No decorative achievements or unearned credit. |
| 36 | Finance → Company exposes recovery, liquidation and archival actions only when authorized by actual state. | No automatic restart, reset or bad-debt write-off. |
| 37 | Quotes and money actions are reviewed and revision-checked; transitions and reopen verify integrity. | No authority assumed for stale or modified data. |
| 38 | Save & recovery preserves the original policy. Settings offers a reviewed isolated current-rules company when eligible. | No in-place recipe retagging, balance or asset transfer. The original save is never overwritten. |
| 39 | Player-visible actions use the same engine as active campaign/fleet tests. | Performance and simulation coverage are QA measurements, not a fake player dashboard. |
| 40 | Sealed source identity, signed private QA package and actual mobile-browser screen evidence are separate checks. | Browser view is not Android device installation, and production release is not authorized. |
