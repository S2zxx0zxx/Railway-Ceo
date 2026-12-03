# UI-02 — Real Railway CEO loading screen

Owner reference: portrait loading screen with wordmark at top, transparent emblem, six station nodes and an actual progress fill; no third-party studio/game links. New original fictional high-speed electric train landscape, separate live HTML/CSS typography RAILWAY above CEO. Original launcher locomotive pixels are isolated into an alpha WebP with no square frame. The previous native launcher and UI-01 900 ms studio intro remain unchanged; startup now transitions to the loading screen before the game module is imported.

## Asset identity

- loading-scene.webp: 600×1066, 56,874 bytes, SHA-256 465b11bf201fb3967e5dc6639d6190cb81166ef1c4f5a6b9df0a5071749dbc41.
- loading-emblem.webp: 192×154 transparent, 11,540 bytes, SHA-256 a7d72c41fa05b316e02455c2ec132ef9c2a04a26bbd00fa97a3e251723d4fe15.
- 68,414 total new image bytes. Generated scene source ID b65aeb5f-ee30-47aa-8220-4e96fd56cb10. Emblem is an isolated foreground derivative of existing private launcher icon; launcher itself is not changed.
- Owner-private staged asset pack Railway_CEO_UI02_Private_Assets.zip, SHA-256 3a37ea8ca07634154a8b0a23a4dacf7ada9521a1f0d2843adf01dfc558b50308. Includes all 36 existing catalogue variants verified against manifest. Private Vite build verifies the two exact new WebPs; no remote requests or generated progress baked into artwork.
- The generated private WebPs are deliberately not committed to the public repository; the existing private-assets separation is preserved. Their integration and exact-byte validator are committed.

## Real loading model

Zero paints first; five equally counted actual startup milestones: loading visuals decoded, application module imported, scenario/session prepared, actual local save presence resolved, initial screen committed (manifest validated, visible hero decoded, selected starter visual resolved to a verified image or an explicit fallback). Completion events may occur in different order; duplicates are ignored. Percentages count completed tasks, not measured bytes or estimated remaining time. The first visible game screen stays inert until 100% and actual completion. Failure remains visible with a retry button and never fakes 100%. Service-worker cache registration is optional background work, not misreported as completed startup. No fake timers or progress loop, no video or canvas, no predecode of the entire train catalogue. The only fixed delay is the previously accepted UI-01 studio display.

No change to engine, save semantics, company creation, APIs, finances, or native launcher. New company and resume screens retain current behavior; subsequent UI stages will redesign those separately. QA includes deterministic startup tests and private browser assertions. Physical device sequence and actual private APK rebuild require the staged assets and Android SDK, and are not claimed passed. Current C40, lifetime persistence, and release/security blockers remain open.

UI-03 supersedes the old onboarding/starter visual readiness requirement: the initial committed view is the new company form, recovery, or authenticated resumed game. See UI_03_COMPANY_SETUP.md.
