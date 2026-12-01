import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';

export const COMMITTED_HASH_BATCH_BYTES = 1024 * 1024;

/** Incremental standard SHA-256 of exact ordered backing ranges; never hashes
 * a concatenation of block digests. Optional per-chunk validation uses the
 * very same bytes as the full digest. No claim about backend internal RSS. */
export async function digestCommittedRanges(options: {
  readonly byteLength: number;
  readonly read: (offset: number, length: number) => Promise<ArrayBuffer>;
  readonly blockSizeBytes?: number;
  readonly validate?: (bytes: Uint8Array, offset: number) => Promise<void>;
}): Promise<string> {
  const block = options.blockSizeBytes ?? 1;
  if (!Number.isSafeInteger(options.byteLength) || options.byteLength <= 0 ||
      !Number.isSafeInteger(block) || block < 1 || block > COMMITTED_HASH_BATCH_BYTES) {
    throw new RangeError('INVALID_COMMITTED_HASH_RANGE');
  }
  const batch = Math.floor(COMMITTED_HASH_BATCH_BYTES / block) * block;
  const digest = sha256.create();
  try {
    for (let offset = 0; offset < options.byteLength;) {
      const length = Math.min(batch, options.byteLength - offset);
      const buffer = await options.read(offset, length);
      if (buffer.byteLength !== length) throw new Error('SHORT_COMMITTED_HASH_READ');
      const bytes = new Uint8Array(buffer);
      digest.update(bytes);
      await options.validate?.(bytes, offset);
      offset += length;
    }
    return bytesToHex(digest.digest());
  } finally {
    digest.destroy();
  }
}
