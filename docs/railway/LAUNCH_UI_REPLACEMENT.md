# Railway CEO private launch replacement

Scope: studio logo, real startup loading, Create Company, locomotive selection, and first visible map. This is a stacked change over the private-play integration branch; it does not modify route creation, dispatch, simulation parameters, or later screens.

- The owner's original wordmark is unchanged. Only its LABS line bounces on initial launch, and reduced-motion users receive the same mark without motion.
- New companies start with no country, station or difficulty preselected. The country selector exposes the current real territory (India). The station selector keeps the reference order, with non-interactive labels for unavailable starts. New Delhi, Kolkata (Howrah Junction), and Mumbai (CSMT) are engine-backed. Bengaluru remains compatible for existing saves. Name and station suggestion bulbs each rotate through valid choices; suggestions remain editable. Neither opening the starter screen nor going back creates data.
- Both starter cards use approved original art and runtime values for speed, range, energy consumption and capacity. The runtime catalogue does not assert manufacturer power, build year, or pantograph metadata; no calibration targets are presented as live specs.
- The first map opens at the authoritative starter marker without auto-opening a drawer. The starter marker opens the existing train list; the reference's later route screens are out of scope. Geographic terrain remains a separate data/rights gate. The installed offline railway corridor graph is labelled as provisional instead of displaying invented terrain.
- The old guest shell is no longer imported in private launch. Dedicated recovery retains the same authenticated export/restore and mirror operations, and has no reset control. The app checks for existing records even when saved company metadata is missing, and never creates a replacement over those records. Healthy saves resume with the existing database, format and company setup.
- No source images from another game, private packaging art, keys, APKs, or raw/derived map data are committed.

## Reproduce before merging

Run the normal game suite, private TypeScript check, and private production build with the approved asset pack. Run `node tools/private-play/verify_ui.mjs --launch-only` against the built bundle. Repeat with `--hub kolkata --difficulty realism --starter electric --reduced-motion` and `--hub mumbai --difficulty easy --starter electric`. The checks exercise the real IndexedDB save and authentic export/import in isolated Chromium, not a mock back end. They stop after the map handoff and recovery; no route is created. Physical Android and the approved geographic basemap are independent acceptance gates.
