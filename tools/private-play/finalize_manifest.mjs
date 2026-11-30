import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';

const server = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true },
});

try {
  const { prepareFictionalIndianCatalog } = await server.ssrLoadModule(
    '/src/rail/catalog/fictional-indian-roster.ts',
  );
  const { catalog } = await prepareFictionalIndianCatalog();
  const rawIndex = JSON.parse(await readFile('private-play-assets/raw-art-index.json', 'utf8'));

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

  await writeFile(
    'private-play-assets/art-manifest.json',
    JSON.stringify({ schemaVersion: 1, assets }, null, 2) + '\n',
    'utf8',
  );
  console.log('Wrote art-manifest.json for catalogSha256:', catalog.sha256, 'models:', assets.length);
} finally {
  await server.close();
}
