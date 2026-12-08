# Railway Control Deck draft

The latest installed Android Finance screenshots showed the old full-page, boxed UI. In this draft, Finance, Company, Shop and Yard open as an accessible overlay; the operation map stays mounted and retains its camera. It is inert behind the modal. The existing in-game close/back controls still return to it.

- Game UI references: [Rail Route](https://store.steampowered.com/app/1124180/Rail_Route/) for operating map context and [Mini Metro](https://dinopoloclub.com/games/mini-metro/) for direct map controls.
- Owner-directed Finance reference: [FinCo-Pilot’s public product tour](https://fincopilot.app/welcome/) and its actual [dashboard screenshot](https://fincopilot.app/welcome/product/dashboard-desktop.webp). The available-balance hierarchy, neutral surfaces, signed movement colors and grouped tools are reimplemented with Railway CEO’s real saved values. Cash flow is plotted in posting order, not as an invented forecast. No FinCo application code, personal account data, services, product assets, or sample amounts are imported.
- Fleet, Orders, catalogue, service, timetable, fuel, spot, route tickets, receipts, map controls and the private in-game menus use the game’s darker control-panel treatment. Only approved original Railway CEO artwork is used. The simulator, finance commands, route graph and save schema are not changed by this UI branch.
- Reproduce with a sealed private bundle: `node tools/private-play/verify_control_deck.mjs <bundle> <evidence>`. This exercises the 360–390 px mobile layout, Finance subpanes, catalogue and saved order history, a committed energy refill, maintenance and timetable, then an actual route dispatch and saved-receipt view.
- This is a stacked draft on the playable-network branch, not an Android release. Native APK safe area and in-place upgrade of this exact UI on a physical phone remain to be tested. Onboarding and other release gates are unchanged.

## FinCo-Pilot detail screens

References read directly from the owner's [FinCo-Pilot frontend](https://github.com/S2zxx0zxx/FinCo-pilot/tree/main/frontend): dashboard for the balance and trend hierarchy; loans for compact balances and terms; assets for the ownership and portfolio visual; reports for the category breakdown; and its theme entry points for typography and short panel entrances. Railway renders independently from its own saved data and commands, using local SVG rather than importing a second frontend stack or anything that connects to FinCo.

The locally bundled Latin and Latin Extended Inter variable font is the same font family loaded by the FinCo entry point. Font bytes come from the [official Google Fonts Inter v20 distribution](https://fonts.googleapis.com/css2?family=Inter:wght@100..900&display=swap); the [Inter OFL notice](../../src/ui/railway/fonts/Inter-OFL.txt) is included in built packages. No font CDN requests in the game. Panel movement respects Reduce Motion.

Bank coverage and Company valuation are entirely based on saved settlement/finance records. Exchange presents current game holdings and valuation, not invented historic stock prices. Energy charts use actual timestamped market prices and report one observation as one, not a trend. Outflow allocation uses the accounting book's posted operating, investing and financing buckets, not cash estimates or sample data.

## Cross-screen FinCo adoption

- Source reference: the owner's FinCo-Pilot SpaceUI dark palette, Open Runde heading type, Inter body and 150 ms press treatment. Offline font assets use the upstream OFL. Guided controls stay over the map; map labels, movement, save data and finance/dispatch calculations are unchanged.
- Orders follows Assets and Accounts: compact expandable train cards with original art, real catalog terms and reviewed actions; saved orders expand into receipts. Yard uses owned/configured filtering and real capacity with station and train details.
- Fuel/Spot exposes unit, exact reviewed quantity/rate/debit and resulting stock. Service/Modify shows current condition and before/after figures only when the game has a corresponding quote or verified stat.
- Timetable offers day grouping only for saved reservations or known next planned departures, distinguished explicitly. Ticket back returns to the selected route without camera movement. Skipped stops are shown only when they can be identified from matching directed graph paths and configured sibling stops.
- Finance chart drill-down shows posted journal entries, not estimates; cash-out breakdown links activate only when entry portions tie back to all authoritative category totals.

## V8.0.1 compact Finance and train controls

- History, Bank, Exchange, Company, Energy and Staff mount only the selected overview or task; a task replaces the previous page, starts its own scroll at the top, and returns explicitly. No changes to saved economic policy or existing journal data. Detailed terms, statements and records remain reachable but not stacked on overview pages. INR and L/kWh entry is converted to exact minor units before asking the existing transaction authority to review.
- Finance Energy opens the same diesel/spot controls as the game HUD and returns to Energy. Pale tank fill is prospective only and tracks selected quantity. MAX respects posted storage, cash and supply; local purchases do not require an internet connection.
- Yard splits capacity from train management. Train details always expose route availability and show actual action blockers. Liquidation and archived saves still cannot dispatch; the UI explains why instead of hiding or bypassing it.
