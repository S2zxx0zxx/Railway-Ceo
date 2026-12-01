import { isValidArchiveKey, type PMTilesSourceLike } from '../map/pmtiles-adapter';
import { PMTILES_INTEGRITY_BLOCK_BYTES, sha256Hex } from './contracts';
import type { RegionStorageBackend } from './storage';
import { digestCommittedRanges } from './committed-hash';

const RANGE_BATCH_BYTES = 1024 * 1024;
const MAX_LOGICAL_RANGE_BYTES = 16 * 1024 * 1024;

export class CorruptedArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CorruptedArchiveError';
  }
}

export interface RangeSourceTelemetry {
  readonly versionKey: string;
  readonly archiveId: string;
  readonly committedKey: string;
  readonly expectedByteLength: number;
  readonly expectedSha256: string;
  readonly blockSizeBytes: number;
  readonly blockCount: number;
  readonly verifiedBlocksRead: number;
  readonly rangeReadCount: number;
  readonly totalBytesRead: number;
  readonly maxSingleReadBytes: number;
  /** Whether this source has received all archive bytes in a single buffer. Not backend RSS. */
  readonly fullArchiveLoadedInMemory: boolean;
  readonly maxBackingRangeReadBytes: number;
  readonly corrupted: boolean;
  readonly corruptionReason: string | null;
}

/**
 * Bounded PMTiles v3 Source backed by durable local RegionStorageBackend range reads.
 *
 * Integrity Guarantees (C05-FIX-01-D):
 * 1. getBytes() uses bounded backing ranges and a single logical response buffer.
 *    Storage backends may have their own memory costs. verifyIntegrity() also
 *    streams backing ranges through standard incremental SHA-256.
 * 2. Verifies touched 16 KiB aligned storage blocks against immutable install-time SHA-256 block
 *    digests before returning a single slice byte (detecting same-size byte corruption immediately).
 * 3. Permanently invalidates itself (and triggers persistent registry corruption callback) once
 *    either verifyIntegrity() or getBytes() fails, so ALL subsequent reads fail closed.
 * 4. Optional external invalidation predicate allows cross-instance/persisted corruption checks.
 */
export class VerifiedInstalledPMTilesSource implements PMTilesSourceLike {
  readonly #versionKey: string;
  readonly #archiveId: string;
  readonly #backend: RegionStorageBackend;
  readonly #committedKey: string;
  readonly #expectedByteLength: number;
  readonly #expectedSha256: string;
  readonly #blockSizeBytes: number;
  readonly #blockSha256s: readonly string[];
  readonly #maxSingleRangeBytes: number;
  readonly #onCorruptionDetected?: (reason: string) => Promise<void> | void;
  readonly #isExternallyInvalidated?: () => Promise<string | null> | string | null;
  #rangeReadCount = 0;
  #totalBytesRead = 0;
  #maxSingleReadBytes = 0;
  #verifiedBlocksRead = 0;
  #fullArchiveLoadedInMemory = false;
  #maxBackingRangeReadBytes = 0;
  #corrupted = false;
  #corruptionReason: string | null = null;

  constructor(options: {
    versionKey: string;
    archiveId: string;
    backend: RegionStorageBackend;
    committedKey: string;
    expectedByteLength: number;
    expectedSha256: string;
    blockSizeBytes?: number;
    blockSha256s: readonly string[];
    maxSingleRangeBytes?: number;
    initialCorrupted?: boolean;
    initialCorruptionReason?: string | null;
    onCorruptionDetected?: (reason: string) => Promise<void> | void;
    isExternallyInvalidated?: () => Promise<string | null> | string | null;
  }) {
    if (!isValidArchiveKey(options.archiveId)) {
      throw new TypeError(`Invalid offline PMTiles archiveId: ${options.archiveId}`);
    }
    if (!Number.isSafeInteger(options.expectedByteLength) || options.expectedByteLength <= 0) {
      throw new TypeError(`Invalid expectedByteLength for ${options.archiveId}`);
    }
    if (!/^[a-f0-9]{64}$/.test(options.expectedSha256)) {
      throw new TypeError(`Invalid expectedSha256 for ${options.archiveId}`);
    }
    const blockSize = options.blockSizeBytes ?? PMTILES_INTEGRITY_BLOCK_BYTES;
    if (!Number.isSafeInteger(blockSize) || blockSize < 1 || blockSize > RANGE_BATCH_BYTES) {
      throw new TypeError('Invalid PMTiles block size');
    }
    const maxRange = options.maxSingleRangeBytes ?? MAX_LOGICAL_RANGE_BYTES;
    if (!Number.isSafeInteger(maxRange) || maxRange < 1 || maxRange > MAX_LOGICAL_RANGE_BYTES) {
      throw new TypeError('Invalid PMTiles logical range cap');
    }
    const expectedBlocks = Math.ceil(options.expectedByteLength / blockSize);
    if (expectedBlocks > 65536 || !Array.isArray(options.blockSha256s) || options.blockSha256s.length !== expectedBlocks ||
        Array.from(options.blockSha256s).some((hash) => typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) {
      throw new TypeError(`Invalid blockSha256s length: expected=${expectedBlocks}, got=${options.blockSha256s?.length}`);
    }
    this.#versionKey = options.versionKey;
    this.#archiveId = options.archiveId;
    this.#backend = options.backend;
    this.#committedKey = options.committedKey;
    this.#expectedByteLength = options.expectedByteLength;
    this.#expectedSha256 = options.expectedSha256;
    this.#blockSizeBytes = blockSize;
    this.#blockSha256s = [...options.blockSha256s];
    this.#maxSingleRangeBytes = maxRange;
    this.#corrupted = Boolean(options.initialCorrupted);
    this.#corruptionReason = options.initialCorruptionReason ?? null;
    this.#onCorruptionDetected = options.onCorruptionDetected;
    this.#isExternallyInvalidated = options.isExternallyInvalidated;
  }

  getKey(): string {
    return this.#archiveId;
  }

  getTelemetry(): RangeSourceTelemetry {
    return {
      versionKey: this.#versionKey,
      archiveId: this.#archiveId,
      committedKey: this.#committedKey,
      expectedByteLength: this.#expectedByteLength,
      expectedSha256: this.#expectedSha256,
      blockSizeBytes: this.#blockSizeBytes,
      blockCount: this.#blockSha256s.length,
      verifiedBlocksRead: this.#verifiedBlocksRead,
      rangeReadCount: this.#rangeReadCount,
      totalBytesRead: this.#totalBytesRead,
      maxSingleReadBytes: this.#maxSingleReadBytes,
      fullArchiveLoadedInMemory: this.#fullArchiveLoadedInMemory,
      maxBackingRangeReadBytes: this.#maxBackingRangeReadBytes,
      corrupted: this.#corrupted,
      corruptionReason: this.#corruptionReason,
    };
  }

  async #markCorrupted(reason: string): Promise<void> {
    this.#corrupted = true;
    this.#corruptionReason = this.#corruptionReason ?? reason;
    await this.#onCorruptionDetected?.(reason);
  }

  async #assertNotInvalidated(): Promise<void> {
    if (this.#corrupted) {
      throw new CorruptedArchiveError(`INSTALLED_PMTILES_CORRUPTED_INVALIDATED: ${this.#corruptionReason}`);
    }
    if (this.#isExternallyInvalidated) {
      const extReason = await this.#isExternallyInvalidated();
      if (extReason) {
        this.#corrupted = true;
        this.#corruptionReason = extReason;
        throw new CorruptedArchiveError(`INSTALLED_PMTILES_CORRUPTED_INVALIDATED: ${extReason}`);
      }
    }
  }

  /**
   * Full backing-asset integrity audit verifying size, every 16 KiB block, and full-file SHA-256.
   * Puts this source (and durable registry record via callback) into fail-closed invalidated state on failure.
   */
  async verifyIntegrity(): Promise<Readonly<{ ok: true } | { ok: false; reason: string }>> {
    if (this.#corrupted) {
      return { ok: false, reason: this.#corruptionReason ?? 'INSTALLED_PMTILES_CORRUPTED_INVALIDATED' };
    }
    const ext = await this.#isExternallyInvalidated?.();
    if (ext) {
      this.#corrupted = true;
      this.#corruptionReason = ext;
      return { ok: false, reason: ext };
    }

    const stat = await this.#backend.committedStat(this.#committedKey);
    if (!stat.exists) {
      const reason = `INSTALLED_PMTILES_MISSING: ${this.#committedKey}`;
      await this.#markCorrupted(reason);
      return { ok: false, reason };
    }
    if (stat.byteLength !== this.#expectedByteLength) {
      const reason = `INSTALLED_PMTILES_SIZE_MISMATCH: expected=${this.#expectedByteLength} actual=${stat.byteLength}`;
      await this.#markCorrupted(reason);
      return { ok: false, reason };
    }
    let actualSha: string;
    try {
      actualSha = await digestCommittedRanges({
        byteLength: this.#expectedByteLength,
        blockSizeBytes: this.#blockSizeBytes,
        read: async (offset, length) => {
          await this.#assertNotInvalidated();
          const bytes = await this.#backend.readCommittedRange(this.#committedKey, offset, length);
          this.#maxBackingRangeReadBytes = Math.max(this.#maxBackingRangeReadBytes, bytes.byteLength);
          if (bytes.byteLength === this.#expectedByteLength) this.#fullArchiveLoadedInMemory = true;
          return bytes;
        },
        validate: async (bytes, offset) => {
          for (let pos = 0; pos < bytes.byteLength; pos += this.#blockSizeBytes) {
            const block = (offset + pos) / this.#blockSizeBytes;
            const actual = await sha256Hex(bytes.subarray(pos, pos + this.#blockSizeBytes));
            if (actual !== this.#blockSha256s[block]) {
              throw new CorruptedArchiveError(`INSTALLED_PMTILES_BLOCK_TABLE_MISMATCH: block=${block}`);
            }
          }
        },
      });
    } catch (error) {
      // A transient I/O failure is not proof of corrupt bytes. It still prevents
      // successful audit; verified mismatch/short read invalidates the archive.
      if (error instanceof CorruptedArchiveError || (error instanceof Error && error.message === 'SHORT_COMMITTED_HASH_READ')) {
        const reason = error.message;
        if (!this.#corrupted) await this.#markCorrupted(reason);
        return { ok: false, reason };
      }
      throw error;
    }
    if (actualSha !== this.#expectedSha256) {
      const reason = `INSTALLED_PMTILES_SHA256_MISMATCH: expected=${this.#expectedSha256} actual=${actualSha}`;
      await this.#markCorrupted(reason);
      return { ok: false, reason };
    }
    const finalStat = await this.#backend.committedStat(this.#committedKey);
    if (!finalStat.exists || finalStat.byteLength !== this.#expectedByteLength) {
      const reason = 'INSTALLED_PMTILES_SIZE_CHANGED_DURING_AUDIT';
      await this.#markCorrupted(reason);
      return { ok: false, reason };
    }
    const finalExt = await this.#isExternallyInvalidated?.();
    if (finalExt) {
      this.#corrupted = true;
      this.#corruptionReason = finalExt;
    }
    return this.#corrupted ? { ok: false, reason: this.#corruptionReason ?? 'INSTALLED_PMTILES_CORRUPTED_INVALIDATED' } : { ok: true };
  }

  async getBytes(offset: number, length: number, signal?: AbortSignal): Promise<{ readonly data: ArrayBuffer }> {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    await this.#assertNotInvalidated();

    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new RangeError(`Invalid PMTiles range offset: ${offset}`);
    }
    if (!Number.isSafeInteger(length) || length < 0 || length > this.#maxSingleRangeBytes) {
      throw new RangeError(`Invalid or oversized PMTiles range length: ${length} (cap=${this.#maxSingleRangeBytes})`);
    }
    if (!Number.isSafeInteger(offset + length)) {
      throw new RangeError(`Range offset+length overflow: ${offset} + ${length}`);
    }
    const stat = await this.#backend.committedStat(this.#committedKey);
    if (!stat.exists) {
      const reason = `INSTALLED_PMTILES_MISSING: ${this.#committedKey}`;
      await this.#markCorrupted(reason);
      throw new CorruptedArchiveError(reason);
    }
    if (stat.byteLength !== this.#expectedByteLength) {
      const reason = `INSTALLED_PMTILES_SIZE_MISMATCH: expected=${this.#expectedByteLength} actual=${stat.byteLength}`;
      await this.#markCorrupted(reason);
      throw new CorruptedArchiveError(reason);
    }
    if (offset >= stat.byteLength) {
      throw new RangeError(`Range offset ${offset} out of bounds for size ${stat.byteLength}`);
    }

    const requestedEnd = Math.min(stat.byteLength, offset + length);
    const outLength = requestedEnd - offset;
    if (outLength === 0) {
      return { data: new ArrayBuffer(0) };
    }

    // Only the response buffer scales with the requested logical length.
    // Backing reads are aligned and batched at <= 1 MiB.
    const firstBlock = Math.floor(offset / this.#blockSizeBytes);
    const lastBlock = Math.floor((requestedEnd - 1) / this.#blockSizeBytes);
    const blocksPerBatch = Math.max(1, Math.floor(RANGE_BATCH_BYTES / this.#blockSizeBytes));
    const slice = new Uint8Array(outLength);
    if (outLength === stat.byteLength) this.#fullArchiveLoadedInMemory = true;
    const abortIfNeeded = () => {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    };
    for (let first = firstBlock; first <= lastBlock; first += blocksPerBatch) {
      abortIfNeeded();
      const last = Math.min(lastBlock, first + blocksPerBatch - 1);
      const alignedStart = first * this.#blockSizeBytes;
      const alignedEnd = Math.min(stat.byteLength, (last + 1) * this.#blockSizeBytes);
      const alignedLen = alignedEnd - alignedStart;
      const alignedBuf = await this.#backend.readCommittedRange(this.#committedKey, alignedStart, alignedLen, signal);
      this.#maxBackingRangeReadBytes = Math.max(this.#maxBackingRangeReadBytes, alignedBuf.byteLength);
      if (alignedBuf.byteLength === stat.byteLength) this.#fullArchiveLoadedInMemory = true;
      abortIfNeeded();
      if (alignedBuf.byteLength !== alignedLen) {
        const reason = `SHORT_RANGE_READ: expected=${alignedLen} actual=${alignedBuf.byteLength}`;
        await this.#markCorrupted(reason);
        throw new CorruptedArchiveError(reason);
      }
      const alignedBytes = new Uint8Array(alignedBuf);
      for (let block = first; block <= last; block++) {
        abortIfNeeded();
        const blockStart = (block - first) * this.#blockSizeBytes;
        const blockEnd = Math.min(alignedLen, blockStart + this.#blockSizeBytes);
        const actual = await sha256Hex(alignedBytes.subarray(blockStart, blockEnd));
        abortIfNeeded();
        if (actual !== this.#blockSha256s[block]) {
          const reason = `CORRUPTED_PMTILES_BLOCK_SHA256_MISMATCH: key=${this.#committedKey} block=${block}`;
          await this.#markCorrupted(reason);
          throw new CorruptedArchiveError(reason);
        }
        this.#verifiedBlocksRead += 1;
      }
      const copyStart = Math.max(offset, alignedStart);
      const copyEnd = Math.min(requestedEnd, alignedEnd);
      slice.set(alignedBytes.subarray(copyStart - alignedStart, copyEnd - alignedStart), copyStart - offset);
    }
    await this.#assertNotInvalidated();
    abortIfNeeded();

    if (offset === 0 && slice.byteLength >= 7) {
      const magic = new TextDecoder().decode(slice.subarray(0, 7));
      if (magic !== 'PMTiles') {
        const reason = `CORRUPTED_PMTILES_MAGIC_HEADER: ${this.#committedKey}`;
        await this.#markCorrupted(reason);
        throw new CorruptedArchiveError(reason);
      }
    }

    this.#rangeReadCount += 1;
    this.#totalBytesRead += slice.byteLength;
    if (slice.byteLength > this.#maxSingleReadBytes) {
      this.#maxSingleReadBytes = slice.byteLength;
    }

    return {
      data: slice.buffer as ArrayBuffer,
    };
  }
}
