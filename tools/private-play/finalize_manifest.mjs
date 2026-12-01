import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { parseCliArgs, resolvePrivatePaths } from './paths.mjs';

const cli = parseCliArgs();
if (cli.help) {
  console.log('Usage: node tools/private-play/finalize_manifest.mjs [--assets-dir <dir>] [--private-root <dir>]');
  process.exit(0);
}
const { repoRoot, assetsDir } = resolvePrivatePaths(cli);

const server = await createServer({
  root: repoRoot,
  server: { middlewareMode: true },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true },
});

try {
  const { prepareFictionalIndianCatalog } = await server.ssrLoadModule(
    '/src/rail/catalog/fictional-indian-roster.ts',
  );
  const { catalog } = await prepareFictionalIndianCatalog();
  const rawIndex = JSON.parse(await readFile(resolve(assetsDir, 'raw-art-index.json'), 'utf8'));

  const assets = Object.values(rawIndex).map((item) => {
    const entry = catalog.entry(item.modelId);
    const ref = catalog.reference(item.modelId);
    return {
      assetId: `art-${item.modelId}-v${entry.modelRevision}`,
      reference: ref,
      sourceSha256: item.sourceSha256,
      creator: item.creator,
      license: 'PROVISIONAL_PRIVATE_OWNER_PLAY_ONLY',
      rightsEvidence: 'original-private-pipeline-asset-not-for-public-store',
      approvalId: 'private-play-provisional-v1',
      disposition: 'APPROVED_RELEASE',
      primary: item.primary,
      fallback: item.fallback,
    };
  });

  const manifestPath = resolve(assetsDir, 'art-manifest.json');
  await writeFile(manifestPath, JSON.stringify({ schemaVersion: 1, assets }, null, 2) + '\n', 'utf8');
  console.log('Wrote art-manifest.json at', manifestPath, 'catalogSha256:', catalog.sha256, 'models:', assets.length);
} finally {
  await server.close();
}
