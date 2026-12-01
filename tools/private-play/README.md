# Railway CEO V5 — Private Playable Build & Asset Pipeline

These scripts produce the private owner-playable offline PWA bundle (`railway-private-dist/`) and debug-signed Android APK (`com.railwayceo.v5.play`), cleanly separated from the `app.railway.qa.*` QA fixture and any unauthorized public production release.

## Verified Reference Toolchain

- **Node.js**: `v24.10.0` (`>=22.12.0` per `package.json`), **npm**: `11.19.1`
- **Python**: `3.13.0` with **Pillow**: `12.3.0` (only needed when regenerating WebP/PNG branding from raw masters)
- **Playwright**: `1.56.1` (pinned in `package.json`; Chromium browser installed via `npx playwright install chromium`)
- **Capacitor**: `@capacitor/core`, `@capacitor/android`, `@capacitor/cli` `8.6.2`
- **Android JDK / Gradle / SDK**: OpenJDK `21.0.8` (Android Studio JBR), Gradle wrapper `8.14.3` (generated inside gitignored `private-play-android/`), Android SDK platforms `android-34`–`android-36`, build-tools `35.0.0` / `36.1.0`

## Path Configuration (Portable Defaults)

No username- or machine-specific paths are hardcoded in these scripts. Configure directories with either CLI flags or environment variables:

- `RAILWAY_PRIVATE_ROOT` (or `--private-root`): base private workspace outside Git (defaults to `../private-out`)
- `RAILWAY_MASTER_ART_DIR` (`--master-art-dir`): folder containing the 7 accepted AI master JPGs plus splash & icon master artwork (defaults to `$RAILWAY_PRIVATE_ROOT/artwork_archive/masters`)
- `RAILWAY_GENERATED_ASSETS` (`--generated-dir`): procedural PNG renders & source archives (defaults to `$RAILWAY_PRIVATE_ROOT/generated_assets`)
- `RAILWAY_PRIVATE_ASSETS` (`--assets-dir`): staged WebP/branding/manifest folder read by Vite (defaults to `./private-play-assets`, gitignored)
- `RAILWAY_PRIVATE_OUT` / `RAILWAY_PRIVATE_BUNDLE` (`--bundle-dir`): Vite PWA output directory (defaults to `./railway-private-dist`, gitignored)
- `RAILWAY_PRIVATE_SCREENSHOTS` (`--screenshots-dir`): Playwright QA screenshot folder (defaults to `$RAILWAY_PRIVATE_ROOT/evidence/ui_screenshots`)
- `RAILWAY_PRIVATE_DELIVERABLES` (`--deliverables-dir`): output folder for the `.apk` and `.sha256` (defaults to `$RAILWAY_PRIVATE_ROOT/deliverables`)

Java/Android SDK discovery uses `JAVA_HOME`, `ANDROID_HOME`, `ANDROID_SDK_ROOT` (plus standard platform defaults on Windows, macOS, and Linux).

## Full Private Rebuild Sequence

1. Install locked Node dependencies:
   ```bash
   npm ci
   ```
2. Render the 11 procedural 3D train/wagon sprites (`proc_rc-*.png`):
   ```bash
   node tools/private-play/render_remaining_3d.mjs --private-root /path/to/RailwayCEO_Private
   ```
3. Encode all 18 rolling stock `960x640` + `480x320` WebP variants, PNG launcher icons (`48..512`), and `720x1280` splash WebP:
   ```bash
   python tools/private-play/build_assets.py --private-root /path/to/RailwayCEO_Private --master-art-dir /path/to/masters
   ```
4. Stamp the catalog-linked `art-manifest.json` using the authoritative `src/rail/catalog/fictional-indian-roster.ts` metadata:
   ```bash
   node tools/private-play/finalize_manifest.mjs
   ```
5. Build the offline PWA bundle (`railway-private-dist/`):
   ```bash
   # Linux/macOS:
   RAILWAY_PRIVATE_PLAY=1 npx vite build --config vite.railway.config.ts
   # PowerShell:
   $env:RAILWAY_PRIVATE_PLAY='1'; npx vite build --config vite.railway.config.ts; Remove-Item Env:RAILWAY_PRIVATE_PLAY
   ```
6. Run isolated Playwright mobile/desktop UI QA (`390x844`, `702x1536`, `800x366`, zero external requests, dispatch/clock/buy/expand/IPO/reload):
   ```bash
   node tools/private-play/verify_ui.mjs --private-root /path/to/RailwayCEO_Private
   ```
7. Build and debug-sign the offline Capacitor Android APK (`com.railwayceo.v5.play`):
   ```bash
   node tools/private-play/build-apk.mjs --private-root /path/to/RailwayCEO_Private
   ```

> **Note:** Private binaries, master JPGs, generated `.webp` assets, `.apk` files, and `RAILWAY_CEO_Private` directories are gitignored and intentionally omitted from version control. Restore them from the private recovery archive (`RAILWAY_CEO_V5_COMPLETE_PRIVATE_RECOVERY_*.zip`).

## UI-02 private loading artwork

Restore the staged `private-play-assets/` directory from the owner-private `Railway_CEO_UI02_Private_Assets.zip` before building. It retains all 36 existing catalogue WebP variants and existing icon/splash bytes, and adds `branding/loading-scene.webp` and `branding/loading-emblem.webp`. The private Vite build verifies their exact SHA-256 and size via `tools/private-play/loading-assets.mjs`; missing/tampered art stops the build. These files remain private, outside the public Git repository. No production manifests are approved. The original UI-01 wordmark is tracked as an exact owner-reviewed private-only source asset.

## UI-04 starter cutouts
Use the newer complete private asset package `Railway_CEO_UI04_Private_Assets.zip`, which preserves UI-02 assets and adds the two transparent starter WebPs. Private build validates both exact SHA-256 digests via `starter-assets.mjs`. Do not publish private artwork. See `docs/railway/UI_04_STARTER_SELECTION.md` for pending simulation calibration.
