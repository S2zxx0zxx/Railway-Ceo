import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { prepareFictionalIndianCatalog } from '../src/rail/catalog/fictional-indian-roster';
import { stagePrivateCatalogArt } from '../tools/private-play/catalog-art-staging';

const expectedCatalog = '625ecc1eaeb63dcb3335a903f6237ca7bdb684ad8b9ca29ede517f0d6a04cb08';
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function withFixture(run: (input: string, output: string, manifest: Awaited<ReturnType<typeof fixture>>) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'railway-rc04-'));
  try {
    const input = join(root, 'input');
    const output = join(root, 'output');
    const manifest = await fixture(input);
    await run(input, output, manifest);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function fixture(input: string) {
  const { catalog } = await prepareFictionalIndianCatalog();
  expect(catalog.sha256).toBe(expectedCatalog);
  const assetDir = join(input, 'art');
  await mkdir(assetDir, { recursive: true });
  const assets = await Promise.all(catalog.snapshot().entries.map(async entry => {
    const model = entry.model.id;
    async function variant(tag: string, size: number) {
      // Synthetic header fixture: tests content addressing, not image decoding.
      const bytes = Buffer.from('RIFF0000WEBP' + model + tag);
      const sha256 = hash(bytes);
      await writeFile(join(assetDir, sha256 + '.webp'), bytes);
      return { sha256, bytes: bytes.length, width: size, height: size };
    }
    return {
      assetId: `art-${model}-v${entry.modelRevision}`, reference: { ...catalog.reference(model) },
      sourceSha256: hash(Buffer.from(model)), creator: 'Synthetic test fixture',
      license: 'PROVISIONAL_PRIVATE_OWNER_PLAY_ONLY',
      approvalId: 'private-play-provisional-v1',
      rightsEvidence: 'original-private-pipeline-asset-not-for-public-store',
      disposition: 'APPROVED_RELEASE',
      primary: await variant('primary', 8), fallback: await variant('fallback', 4),
    };
  }));
  const manifest = { schemaVersion: 1, assets };
  await writeFile(join(input, 'art-manifest.json'), JSON.stringify(manifest));
  return manifest;
}

describe('RC-04 private V6 catalogue art staging', () => {
  it('retains all 18 existing model bindings and 36 assets byte-for-byte, ignoring an unbound file', async () => {
    await withFixture(async (input, output, manifest) => {
      await writeFile(join(input, 'art', 'reference-free-qa-fixture.webp'), 'Unbound test fixture');
      await stagePrivateCatalogArt(input, output);
      expect(await readFile(join(output, 'private-art-manifest.json'))).toEqual(await readFile(join(input, 'art-manifest.json')));
      const names = manifest.assets.flatMap(row => [row.primary, row.fallback].map(x => x.sha256 + '.webp')).sort();
      expect(names).toHaveLength(36);
      expect(await readdir(join(output, 'railway-art'))).toEqual(names);
      for (const name of names) {
        expect(await readFile(join(output, 'railway-art', name))).toEqual(await readFile(join(input, 'art', name)));
      }
    });
  });

  it.each(['missing-model', 'stale-reference', 'wrong-scope', 'wrong-asset-id'] as const)(
    'rejects %s without copying any catalogue bytes', async problem => {
      await withFixture(async (input, output, manifest) => {
        const row = manifest.assets[0];
        if (problem === 'missing-model') manifest.assets.pop();
        if (problem === 'stale-reference') row.reference.modelRevision += 1;
        if (problem === 'wrong-scope') row.license = 'Unverified fixture';
        if (problem === 'wrong-asset-id') row.assetId = 'not-the-catalogue-model';
        await writeFile(join(input, 'art-manifest.json'), JSON.stringify(manifest));
        await expect(stagePrivateCatalogArt(input, output)).rejects.toThrow();
        await expect(lstat(output)).rejects.toMatchObject({ code: 'ENOENT' });
      });
    },
  );

  it.each(['missing', 'same-size-modified'] as const)('rejects %s WebP bytes', async problem => {
    await withFixture(async (input, output, manifest) => {
      const name = join(input, 'art', manifest.assets.at(-1)!.fallback.sha256 + '.webp');
      if (problem === 'missing') await rm(name);
      else {
        const bytes = await readFile(name);
        bytes[bytes.length - 1] ^= 1;
        await writeFile(name, bytes);
      }
      await expect(stagePrivateCatalogArt(input, output)).rejects.toThrow(
        problem === 'missing' ? /ENOENT/ : /hash mismatch/,
      );
      await expect(lstat(output)).rejects.toMatchObject({ code: 'ENOENT' });
    });
  });
});
