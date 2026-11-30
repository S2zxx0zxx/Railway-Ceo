# F03 input reconciliation — 30 November 2026

This records existing project decisions and missing evidence. It grants no data rights, policy approval, or release authorization. Exact linked original IDs remain in F01_F12_WORK_STATUS.json and the master ledger.

| Gate | Existing evidence | Still required | Impact |
|---|---|---|---|
| Real geography | C01_CIVILIAN_MAP_SCOPE.json records the owner's India-only civilian pilot direction, private India-PC handling and reported DST email. Earlier technical R13 evidence is retained. | Sanitized permitted-territory and actual screening evidence, applicable rights/redistribution review and approved processing scope. The real 247546068-byte PBF is absent here. Do not transfer it to this environment. | F04, and real-data acceptance of F05–F12. |
| Scenario and economics | C09_POLICY_VISUAL_CONTRACT.md and C09_POLICY_CROSSWALK.json retain proposed policies and original E/GP/UI contracts. | Approved versioned roster, starter/base, units/rates, difficulty/clock, finance, demand, calibration and reward policies. Existing synthetic fixture values are not owner approval. | F05–F08 and balance acceptance. |
| Art and identity | Bundled concept sheets are private draft references. C36_PREPARATION_REPORT.md records unresolved model mapping. Release art registry is empty. | Exact model/revision mapping, rights/brand and visual approval, actual approved assets. Do not map real locomotive names to fictional concepts arbitrarily. | F08, F09, F11. |
| Publisher and privacy | release-rights.json has PENDING_OWNER project/brand fields and no scenario/region approval. package-identity.json has null production fields. | Publisher/privacy/contact/origin/transfer decisions; reviewed app ID, versions, SDK/tool/resource identity, and unsigned packaging approval. | F09, F11. |
| Device acceptance | Existing CI and this Work run provide synthetic Chromium evidence, not an owner physical phone. | Supported physical Android and installed PWA sustained 1x, storage/process-death/upgrade/thermal/battery results with approved real data. | F10; no emulator substitution. |
| Calibration input | Historical ALTRIOS and OSRD findings remain in their original reports. | Authentic missing Kokam_NMC_75Ah.xlsx resource and approved holdout/tolerances; actual Indian timetable/graph evidence. | F07 and dependent acceptance. |

Do not repeat an already accepted local toolchain installation or PBF scan merely because this cloud session cannot inspect the private PC. Resume from the existing sanitized R13 evidence and resolve the specific missing scope/screening inputs. Existing local-only instructions remain in OWNER_EXECUTION_PROTOCOL.md and the private recovery archives. No raw or derived geography, sensitive attributes, keys, or identity documents should be put in Git.

The F01/F02 engineering checkpoint does not unlock dependent production acceptance. No production signing, merge or publication has been authorized.

## Provisional Private Owner-Play Track vs Production Release Gates — 01 December 2026

Per explicit owner prioritization ("private playable APK first, play personally, improve based on feedback; store publication later separately"):
- Provisional private-only modules (`src/rail/catalog/fictional-indian-roster.ts`, `src/rail/guest/private-indian-network.ts`, `src/rail/guest/private-indian-scenarios.ts`, `private-play/`, portable `tools/private-play/*`, and debug APK `com.railwayceo.v5.play`) implement an offline playable Indian corridor game for private owner evaluation only.
- All production factory registries (`release-rights.json`, `release-security.json`, `package-identity.json`, `release-index.json`, `release-art.json`) remain untouched and unapproved. All F03 external legal, real-PBF (`eastern-zone-261101.osm.pbf`), SoI, calibration, rights, publisher, and physical-device gates listed above remain open before any public release or store distribution.
