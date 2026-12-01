import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

export const LOADING_ARTWORK = Object.freeze({
  'loading-scene.webp': Object.freeze({ bytes: 56874, sha256: '465b11bf201fb3967e5dc6639d6190cb81166ef1c4f5a6b9df0a5071749dbc41' }),
  'loading-emblem.webp': Object.freeze({ bytes: 11540, sha256: 'a7d72c41fa05b316e02455c2ec132ef9c2a04a26bbd00fa97a3e251723d4fe15' }),
});

export async function verifyLoadingAssets(privateAssetsDir) {
  for (const [name, expected] of Object.entries(LOADING_ARTWORK)) {
    const path = resolve(privateAssetsDir, 'branding', name);
    const bytes = await readFile(path).catch(() => { throw Error('UI-02 private loading artwork missing: ' + path + '. Restore Railway_CEO_UI02_Private_Assets.zip.'); });
    if (bytes.length !== expected.bytes || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP' ||
        createHash('sha256').update(bytes).digest('hex') !== expected.sha256) throw Error('UI-02 loading artwork identity mismatch: ' + name);
  }
}
