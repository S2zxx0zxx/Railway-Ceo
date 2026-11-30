import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Absolute path to the repository root resolved from this helper location. */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Parse `--key value` and `--key=value` CLI options into a plain lookup object. */
export function parseCliArgs(argv = process.argv.slice(2)) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '-h' || token === '--help') {
      out.help = '1';
      continue;
    }
    if (!token.startsWith('--')) continue;
    const eq = token.indexOf('=');
    if (eq !== -1) {
      out[token.slice(2, eq)] = token.slice(eq + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      out[token.slice(2)] = argv[i + 1];
      i += 1;
    } else {
      out[token.slice(2)] = '1';
    }
  }
  return out;
}

/** Resolve all private-play pipeline directories via CLI flags, env vars, or repo-relative defaults. */
export function resolvePrivatePaths(cli = parseCliArgs()) {
  const privateRoot = resolve(
    cli['private-root'] || process.env.RAILWAY_PRIVATE_ROOT || resolve(REPO_ROOT, '..', 'private-out'),
  );
  const generatedDir = resolve(
    cli['generated-dir'] || process.env.RAILWAY_GENERATED_ASSETS || resolve(privateRoot, 'generated_assets'),
  );
  const assetsDir = resolve(
    cli['assets-dir'] || process.env.RAILWAY_PRIVATE_ASSETS || resolve(REPO_ROOT, 'private-play-assets'),
  );
  const bundleDir = resolve(
    cli['bundle-dir']
      || process.env.RAILWAY_PRIVATE_OUT
      || process.env.RAILWAY_PRIVATE_BUNDLE
      || resolve(REPO_ROOT, 'railway-private-dist'),
  );
  const androidWorkDir = resolve(
    cli['android-work-dir'] || process.env.RAILWAY_PRIVATE_ANDROID_WORK || resolve(REPO_ROOT, 'private-play-android'),
  );
  const deliverablesDir = resolve(
    cli['deliverables-dir'] || process.env.RAILWAY_PRIVATE_DELIVERABLES || resolve(privateRoot, 'deliverables'),
  );
  const screenshotsDir = resolve(
    cli['screenshots-dir']
      || cli['out-dir']
      || process.env.RAILWAY_PRIVATE_SCREENSHOTS
      || resolve(privateRoot, 'evidence', 'ui_screenshots'),
  );
  return {
    repoRoot: REPO_ROOT,
    privateRoot,
    generatedDir,
    assetsDir,
    bundleDir,
    androidWorkDir,
    deliverablesDir,
    screenshotsDir,
  };
}

/** Return the first candidate directory containing the required marker path. */
export function findWithMarker(candidates, markerRelativePath) {
  return candidates.filter(Boolean).find(base => existsSync(resolve(base, markerRelativePath)));
}
