# UI-01 — SATZZXZXX LABS startup wordmark

Scope: private playable Android WebView / offline PWA entry only. Native app launcher icon and Android launch theme remain unchanged. On cold document startup, the static HTML wordmark paints above the existing game root. The game mounts concurrently; the intro is removed after the app's first React commit and a minimum 900 ms interval after two animation frames following image decoding. No extra intro on internal navigation or foreground resume without document reload. No external fonts, video, canvas, shaders, network services or animation loops.

Approved owner reference: original SATZZXZXX LABS text-only generated design, black background, white bold wordmark, no third-party logo. Cropped and grayscale-quantized to a 500 x 109 lossless WebP, 3,206 bytes, SHA-256 7ce6f5bce8d516e988f9f537122f8a9470fd640687cacf15b0f02ba70508acfb. Background is CSS black; visible wordmark width 66vw capped at 620px. Vite handles the local asset and offline HTML/bundle precaching. No production art-rights approval asserted.

Existing gameplay, scenario, economy, database names, company choices, native icon, save system and API contracts are unchanged. The 900 ms minimum is an implementation default, subject to owner feedback.

Focused verification: node --test tools/private-play/studio-startup.node.mjs (4 tests passed locally before push). Existing private browser verifier additionally checks static pre-script paint, image dimensions, black background, inert game root and removal before interaction. Full build and device launch sequence require the locked dependencies, private assets and Android SDK; no physical-device verification or APK rebuild is claimed. Existing C40 and lifetime-persistence gates remain open.

Next screen: wait for owner reference; do not redesign onboarding or loading here.

CI remediation: register the exact owner-approved original wordmark; rename standalone Node test so Vitest does not discover it. No quarantine bypass or general release approval.

Follow-up: distinguish owner-approved repository/private-play use from pending production asset clearance. The exact studio-wordmark path is registered in a narrow private-only category and production bundle digest-exclusion checks remain unchanged. A separate npm full (development dependency) audit reported one critical advisory; not waived or claimed fixed in UI work.

UI-02 follow-up: the studio phase now hands off to the separate real-progress loader before game module import. The older concurrent mounting design is superseded by UI_02_REAL_LOADING.md; the 900 ms brand display and exact wordmark are preserved.
