// FA-011: Authenticated lossless domain archive segments & checkpoint verification.
// Pure ES module (browser + Android + Node compatible) providing synchronous
// deterministic SHA-256 digests so synchronous domain books can compact past
// 8,192 active entries without losing history or breaking determinism.
import { fastCanonicalString } from './authenticated-state';

export const DOMAIN_COMPACT_TRIGGER = 8192;
export const DOMAIN_SEGMENT_SIZE = 2048;
export const DOMAIN_MAX_LIST_SIZE = 100000;
export const GENESIS_SEGMENT_SHA256 = '0'.repeat(64);

export interface SealedDomainSegment<T, S = unknown> {
  readonly segmentIndex: number;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly count: number;
  readonly prevSegmentSha256: string;
  readonly entriesSha256: string;
  readonly stateDigest: string;
  readonly checkpointSha256: string;
  entries: T[];
  readonly stateAfter?: S;
}

export interface DomainArchive<T, S = unknown> {
  segments: SealedDomainSegment<T, S>[];
  readonly totalArchivedCount: number;
  readonly tailSegmentSha256: string;
}

// FIPS 180-4 SHA-256 (UTF-8) synchronous implementation for deterministic browser/Node hashing.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const H0 = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);
const utf8Encoder = new TextEncoder();
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

export function sha256Sync(text: string): string {
  const bytes = utf8Encoder.encode(text);
  const len = bytes.length;
  const bitLen = BigInt(len) * 8n;
  const totalLen = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(totalLen);
  buf.set(bytes);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(totalLen - 8, Number((bitLen >> 32n) & 0xffffffffn), false);
  view.setUint32(totalLen - 4, Number(bitLen & 0xffffffffn), false);

  const w = new Uint32Array(64);
  let h0 = H0[0], h1 = H0[1], h2 = H0[2], h3 = H0[3];
  let h4 = H0[4], h5 = H0[5], h6 = H0[6], h7 = H0[7];

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + temp1) | 0;
      d = c; c = b; b = a; a = (temp1 + temp2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false); outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false); outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false); outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false); outView.setUint32(28, h7, false);
  let hex = '';
  for (let i = 0; i < 32; i++) hex += HEX[out[i]];
  return hex;
}

export function hashCanonicalSync(value: unknown): string {
  return sha256Sync(fastCanonicalString(value));
}

const verifiedArchives = new WeakSet<object>();

export function emptyDomainArchive<T, S = unknown>(): DomainArchive<T, S> {
  return {
    segments: [],
    totalArchivedCount: 0,
    tailSegmentSha256: GENESIS_SEGMENT_SHA256,
  };
}

export function sealSegment<T, S = unknown>(
  segmentIndex: number,
  startOffset: number,
  prevSegmentSha256: string,
  entries: readonly T[],
  stateAfter?: S,
): SealedDomainSegment<T, S> {
  const count = entries.length;
  const endOffset = startOffset + count;
  const entriesSha256 = hashCanonicalSync(entries);
  const stateDigest = hashCanonicalSync(stateAfter ?? null);
  const checkpointSha256 = hashCanonicalSync({
    segmentIndex,
    startOffset,
    endOffset,
    count,
    prevSegmentSha256,
    entriesSha256,
    stateDigest,
  });
  return {
    segmentIndex,
    startOffset,
    endOffset,
    count,
    prevSegmentSha256,
    entriesSha256,
    stateDigest,
    checkpointSha256,
    entries: [...entries],
    ...(stateAfter !== undefined ? { stateAfter } : {}),
  };
}

type AnySealedSegment<T, S = unknown> = Omit<SealedDomainSegment<T, S>, 'entries'> & { readonly entries: readonly T[] };
export function verifyDomainArchive<T, S = unknown>(
  archive: Readonly<{ segments: readonly AnySealedSegment<T, S>[]; readonly totalArchivedCount: number; readonly tailSegmentSha256: string }> | undefined,
  validateEntries?: (entries: readonly T[], segment: AnySealedSegment<T, S>) => void,
): void {
  if (!archive) return;
  if (typeof archive === 'object' && archive !== null && verifiedArchives.has(archive)) return;
  let prev = GENESIS_SEGMENT_SHA256;
  let total = 0;
  for (let i = 0; i < archive.segments.length; i++) {
    const seg = archive.segments[i];
    if (seg.segmentIndex !== i || seg.startOffset !== total || seg.count !== seg.entries.length || seg.endOffset !== seg.startOffset + seg.count) {
      throw new TypeError(`DomainArchive: segment ${i} offset/count mismatch`);
    }
    if (seg.prevSegmentSha256 !== prev) {
      throw new TypeError(`DomainArchive: segment ${i} chain hash mismatch`);
    }
    const entriesSha = hashCanonicalSync(seg.entries);
    if (entriesSha !== seg.entriesSha256) {
      throw new TypeError(`DomainArchive: segment ${i} entries sha256 mismatch`);
    }
    const stateDigest = hashCanonicalSync(seg.stateAfter ?? null);
    const checkpointSha = hashCanonicalSync({
      segmentIndex: seg.segmentIndex,
      startOffset: seg.startOffset,
      endOffset: seg.endOffset,
      count: seg.count,
      prevSegmentSha256: seg.prevSegmentSha256,
      entriesSha256: seg.entriesSha256,
      stateDigest,
    });
    if (checkpointSha !== seg.checkpointSha256) {
      throw new TypeError(`DomainArchive: segment ${i} checkpoint sha256 mismatch`);
    }
    if (validateEntries) validateEntries(seg.entries, seg);
    prev = seg.checkpointSha256;
    total += seg.count;
  }
  if (total !== archive.totalArchivedCount || prev !== archive.tailSegmentSha256) {
    throw new TypeError('DomainArchive: header summary mismatch');
  }
  if (typeof archive === 'object' && archive !== null) verifiedArchives.add(archive);
}

/**
 * Append-only prefix compaction: when active items reach `trigger`, seal the oldest
 * `segmentSize` items into an authenticated immutable segment so active arrays remain
 * bounded while retaining 100% of historical entries losslessly.
 */
export function compactAppendLog<T, S = unknown>(
  existing: DomainArchive<T, S> | undefined,
  active: readonly T[],
  options?: {
    trigger?: number;
    segmentSize?: number;
    stateAfterSegment?: (segmentEntries: readonly T[], priorArchive: DomainArchive<T, S>) => S;
  },
): { archive: DomainArchive<T, S> | undefined; tail: T[]; compacted: boolean } {
  const trigger = options?.trigger ?? DOMAIN_COMPACT_TRIGGER;
  const segmentSize = options?.segmentSize ?? DOMAIN_SEGMENT_SIZE;
  if (active.length < trigger) {
    return { archive: existing, tail: active as T[], compacted: false };
  }
  let current = existing ?? emptyDomainArchive<T, S>();
  const segments = [...current.segments];
  let offset = 0;
  while (active.length - offset >= trigger) {
    const chunk = active.slice(offset, offset + segmentSize);
    const stateAfter = options?.stateAfterSegment?.(chunk, current);
    const seg = sealSegment(
      segments.length,
      current.totalArchivedCount,
      current.tailSegmentSha256,
      chunk,
      stateAfter,
    );
    segments.push(seg);
    current = {
      segments,
      totalArchivedCount: current.totalArchivedCount + chunk.length,
      tailSegmentSha256: seg.checkpointSha256,
    };
    offset += segmentSize;
  }
  return {
    archive: current,
    tail: active.slice(offset),
    compacted: true,
  };
}

/**
 * Stateful collection compaction (e.g., closed trips/records): seals up to `segmentSize`
 * terminal entries in deterministic existing array order when total active count >= `trigger`.
 */
export function compactTerminalEntries<T, S = unknown>(
  existing: DomainArchive<T, S> | undefined,
  active: readonly T[],
  isTerminal: (item: T) => boolean,
  options?: {
    trigger?: number;
    segmentSize?: number;
    stateAfterSegment?: (segmentEntries: readonly T[], priorArchive: DomainArchive<T, S>) => S;
  },
): { archive: DomainArchive<T, S> | undefined; tail: T[]; compacted: boolean } {
  const trigger = options?.trigger ?? DOMAIN_COMPACT_TRIGGER;
  const segmentSize = options?.segmentSize ?? DOMAIN_SEGMENT_SIZE;
  if (active.length < trigger) {
    return { archive: existing, tail: active as T[], compacted: false };
  }
  const sealable: T[] = [];
  const keep: T[] = [];
  for (let i = 0; i < active.length; i++) {
    const item = active[i];
    if (sealable.length < segmentSize && isTerminal(item)) {
      sealable.push(item);
    } else {
      keep.push(item);
    }
  }
  if (sealable.length < segmentSize) {
    return { archive: existing, tail: active as T[], compacted: false };
  }
  const prior = existing ?? emptyDomainArchive<T, S>();
  const stateAfter = options?.stateAfterSegment?.(sealable, prior);
  const seg = sealSegment(
    prior.segments.length,
    prior.totalArchivedCount,
    prior.tailSegmentSha256,
    sealable,
    stateAfter,
  );
  const archive: DomainArchive<T, S> = {
    segments: [...prior.segments, seg],
    totalArchivedCount: prior.totalArchivedCount + sealable.length,
    tailSegmentSha256: seg.checkpointSha256,
  };
  return { archive, tail: keep, compacted: true };
}

export function flattenDomainEntries<T>(archive: DomainArchive<T> | undefined, tail: readonly T[]): T[] {
  if (!archive || archive.segments.length === 0) return [...tail];
  const out: T[] = [];
  for (const seg of archive.segments) {
    for (const entry of seg.entries) out.push(entry);
  }
  for (const entry of tail) out.push(entry);
  return out;
}
