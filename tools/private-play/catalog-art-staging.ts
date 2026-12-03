// Build-only private catalogue admission. Runtime still validates decoded dimensions.
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { artFilename, decodeArtManifest, verifyArtworkBytes } from '../../src/rail/catalog/artwork';
import { prepareFictionalIndianCatalog } from '../../src/rail/catalog/fictional-indian-roster';

export async function stagePrivateCatalogArt(input: string, output: string): Promise<void> {
  const { catalog } = await prepareFictionalIndianCatalog();
  const manifestPath = resolve(input, 'art-manifest.json');
  const manifestStat = await lstat(manifestPath);
  if (!manifestStat.isFile() || manifestStat.size > 128 * 1024) {
    throw Error('RC-04 invalid private catalogue artwork manifest file');
  }
  const manifestBytes = await readFile(manifestPath);
  const manifest = decodeArtManifest(JSON.parse(manifestBytes.toString('utf8')));
  if (manifest.assets.length !== catalog.snapshot().entries.length) {
    throw Error('RC-04 exactly one artwork row is required for each private catalogue model');
  }

  const variants = new Map<string, Buffer>();
  for (const row of manifest.assets) {
    // Full reference (catalogue digest and both revisions), not a guessed model ID.
    const entry = catalog.resolve(row.reference);
    if (row.assetId !== `art-${entry.model.id}-v${entry.modelRevision}` ||
        row.license !== 'PROVISIONAL_PRIVATE_OWNER_PLAY_ONLY' ||
        row.approvalId !== 'private-play-provisional-v1' ||
        row.rightsEvidence !== 'original-private-pipeline-asset-not-for-public-store') {
      throw Error('RC-04 missing exact private catalogue art scope and identity');
    }
    for (const variant of [row.primary, row.fallback]) {
      const name = artFilename(variant);
      let bytes = variants.get(name);
      if (!bytes) {
        const path = resolve(input, 'art', name);
        const stat = await lstat(path);
        if (!stat.isFile() || stat.size !== variant.bytes) {
          throw Error('RC-04 staged WebP is not the declared regular file: ' + name);
        }
        bytes = await readFile(path);
      }
      await verifyArtworkBytes(bytes, variant);
      variants.set(name, bytes);
    }
  }

  // Nothing is written until all exact model references and bytes pass.
  // Files without a manifest binding are not read, copied or precached.
  const destination = resolve(output, 'railway-art');
  await mkdir(destination, { recursive: true });
  for (const [name, bytes] of variants) {
    await writeFile(resolve(destination, name), bytes);
  }
  await writeFile(resolve(output, 'private-art-manifest.json'), manifestBytes);
}
