/**
 * Process-local authenticated state and structural Merkle hashing utilities.
 *
 * Security model:
 * - Only deeply frozen objects constructed or verified by internal decoders
 *   enter the trusted `WeakSet`/`WeakMap` caches.
 * - Foreign, mutable, shallow-frozen, or JSON-deserialized inputs never enter
 *   these caches until they pass full cold validation.
 * - `merkleHash` depends purely on canonical JSON values (independent of object
 *   identity, batch size, or partition boundaries) and uses fixed 256-element
 *   blocks for large arrays so incremental appends/updates re-hash O(1) blocks.
 */

import { sha256Sync } from './domain-checkpoint';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const BLOCK_SIZE = 256;

const verifiedFrozen = new WeakSet<object>();
const hashCache = new WeakMap<object, string>();
const canonicalCache = new WeakMap<object, string>();

const primitiveDigests=new Map<string,string>();
const blockDigestCache = new Map<string, string>();
// A verified append can reuse full prefix blocks by construction, even
// after the recent-array hint ring switches to another economic domain.
const provenArrayPrefix=new WeakMap<object,readonly (string|undefined)[]>();
const recentArrayBlocks: { arr: readonly unknown[]; fullBlocks: readonly string[] }[] = [];

function cachedBlockDigestSync(key: string): string {
  let d = blockDigestCache.get(key);
  if (d !== undefined) return d;
  d = sha256Sync(key);
  if (blockDigestCache.size >= 4096) {
    blockDigestCache.delete(blockDigestCache.keys().next().value!);
  }
  blockDigestCache.set(key, d);
  return d;
}

export async function sha256Hex(text: string): Promise<string> {
  return sha256Sync(text);
}

export function isTrustedFrozen(value: unknown): value is object {
  return value !== null && typeof value === 'object' && verifiedFrozen.has(value);
}

/** O(1) shallow freeze for internally constructed arrays whose elements are already trusted-frozen. */
export function freezeTrustedArray<T>(arr: T[]): readonly T[] {
  Object.freeze(arr);
  verifiedFrozen.add(arr);
  return arr;
}

/** Build the new array here rather than accepting a caller's claimed prefix.
 * The hint changes no digest grammar and never applies to deserialized data. */
export function appendTrustedArray<T>(prior:readonly T[],suffix:readonly T[]):readonly T[]{
  const known=isTrustedFrozen(prior)?provenArrayPrefix.get(prior):undefined;
  const next=known?freezeTrustedArray([...prior,...suffix.map(x=>trustAndFreeze(x))]):trustAndFreeze([...prior,...suffix]);
  if(known)provenArrayPrefix.set(next,known);
  return next;
}

/** Apply the edit internally before reusing any evidence. For a same-length
 * edit, unaffected blocks on either side retain exact positions. A length
 * change retains only complete blocks strictly before the edit. */
export function editTrustedArray<T>(prior:readonly T[],index:number,deleteCount:number,suffix:readonly T[]):T[]{
  if(!Number.isSafeInteger(index)||index<0||index>prior.length||!Number.isSafeInteger(deleteCount)||
    deleteCount<0||index+deleteCount>prior.length)throw RangeError('array edit bounds');
  const next=prior.slice();
  next.splice(index,deleteCount,...suffix.map(x=>trustAndFreeze(x)));
  const known=isTrustedFrozen(prior)?provenArrayPrefix.get(prior):undefined;
  if(!known)return trustAndFreeze(next);
  const begin=Math.floor(index/BLOCK_SIZE),end=Math.ceil((index+deleteCount)/BLOCK_SIZE);
  let retained:readonly (string|undefined)[];
  if(suffix.length===deleteCount){
    const copy=known.slice();
    for(let i=begin;i<end&&i<copy.length;i++)copy[i]=undefined;
    retained=copy;
  }else retained=known.slice(0,begin);
  freezeTrustedArray(next);
  if(retained.length)provenArrayPrefix.set(next,retained);
  return next;
}

/** Deep-freeze an internally constructed canonical value and mark it trusted. */
export function trustAndFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (verifiedFrozen.has(value)) return value;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) trustAndFreeze(value[i]);
  } else {
    for (const k of Object.keys(value)) {
      trustAndFreeze((value as Record<string, unknown>)[k]);
    }
  }
  Object.freeze(value);
  verifiedFrozen.add(value);
  return value;
}

/** Canonicalize a plain JSON value (rejecting invalid numbers, accessors, non-plain objects). */
export function canonicalJsonValue(v: unknown, depth = 0): unknown {
  if (depth > 128) throw new Error('JSON nesting limit');
  if (v !== null && typeof v === 'object' && verifiedFrozen.has(v)) return v;
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || Object.is(v, -0) || (Number.isInteger(v) && !Number.isSafeInteger(v))) {
      throw new TypeError('invalid JSON number');
    }
    return v;
  }
  if (Array.isArray(v)) {
    const out = new Array(v.length);
    for (let i = 0; i < v.length; i++) {
      if (!(i in v)) throw new TypeError('sparse array');
      out[i] = canonicalJsonValue(v[i], depth + 1);
    }
    return out;
  }
  if (typeof v !== 'object') throw new TypeError('non-JSON value');
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) throw new TypeError('non-plain object');
  const rec = v as Record<string, unknown>;
  const keys = Object.keys(rec).sort(cmp);
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const d = Object.getOwnPropertyDescriptor(rec, k);
    if (!d || !('value' in d)) throw new TypeError('accessor property not allowed');
    out[k] = canonicalJsonValue(d.value, depth + 1);
  }
  return out;
}

export function fastCanonicalString(v: unknown): string {
  if (v !== null && typeof v === 'object' && verifiedFrozen.has(v)) {
    const cached = canonicalCache.get(v);
    if (cached !== undefined) return cached;
  }
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) {
    const parts = new Array<string>(v.length);
    for (let i = 0; i < v.length; i++) parts[i] = fastCanonicalString(v[i]);
    const s = '[' + parts.join(',') + ']';
    if (verifiedFrozen.has(v)) canonicalCache.set(v, s);
    return s;
  }
  const rec = v as Record<string, unknown>;
  const keys = Object.keys(rec).sort(cmp);
  const parts = new Array<string>(keys.length);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    parts[i] = JSON.stringify(k) + ':' + fastCanonicalString(rec[k]);
  }
  const s = '{' + parts.join(',') + '}';
  if (verifiedFrozen.has(v)) canonicalCache.set(v, s);
  return s;
}

/**
 * Deterministic structural SHA-256 hash.
 * - For primitives and small objects/arrays (<= BLOCK_SIZE), matches canonical JSON hash directly
 *   with a WeakMap cache on verifiedFrozen nodes.
 * - For arrays larger than BLOCK_SIZE (256), splits into fixed 256-element blocks
 *   and hashes the array of block hashes, yielding O(BLOCK_SIZE) work on single-item updates/appends.
 * - For plain objects with >= 4 keys where at least one child is a large array/object,
 *   hashes sorted [key, childHash] pairs so unchanged sub-books reuse cached hashes in O(1).
 */
const OBJ_BLOCK = 64;
const recentObjBlocks: {
  rec: Record<string, unknown>;
  rawKeys: string[];
  sortedKeys: string[];
  fullBlocks: string[];
}[] = [];

export function merkleHashSync(v: unknown): string {
  if (v !== null && typeof v === 'object' && verifiedFrozen.has(v)) {
    const cached = hashCache.get(v);
    if (cached !== undefined) return cached;
  }
  let digest: string;
  if (v === null || typeof v !== 'object') {
    const text=JSON.stringify(v);
    if(typeof text==='string'&&text.length<=128){
      const found=primitiveDigests.get(text);
      if(found!==undefined)return found;
      digest=sha256Sync(text);
      if(primitiveDigests.size>=2048)primitiveDigests.delete(primitiveDigests.keys().next().value!);
      primitiveDigests.set(text,digest);
    }else digest=sha256Sync(text);
  } else if (Array.isArray(v)) {
    let hasObjectChild = false;
    if (v.length <= 16) {
      for (let i = 0; i < v.length; i++) {
        if (v[i] !== null && typeof v[i] === 'object') {
          hasObjectChild = true;
          break;
        }
      }
    }
    if (!hasObjectChild && v.length <= 16) {
      digest = sha256Sync(fastCanonicalString(v));
    } else if (hasObjectChild && v.length <= BLOCK_SIZE) {
      const parts = new Array<string>(v.length);
      for (let j = 0; j < v.length; j++) {
        const item = v[j];
        parts[j] = item !== null && typeof item === 'object' && verifiedFrozen.has(item)
          ? (hashCache.get(item) ?? merkleHashSync(item))
          : merkleHashSync(item);
      }
      digest = sha256Sync('arr:' + v.length + ':' + parts.join(','));
    } else {
      const blocks: string[] = [];
      const fullBlocks: string[] = [];
      const proven=isTrustedFrozen(v)?provenArrayPrefix.get(v):undefined;
      let lastHint: { arr: readonly unknown[]; fullBlocks: readonly string[] } | undefined;
      for (let r = recentArrayBlocks.length - 1; !proven&&r >= 0; r--) {
        const cand = recentArrayBlocks[r];
        if (cand.fullBlocks.length > 0 && v.length >= BLOCK_SIZE && cand.arr[0] === v[0]) {
          lastHint = cand;
          break;
        }
      }
      for (let i = 0, blkIdx = 0; i < v.length; i += BLOCK_SIZE, blkIdx++) {
        const end = Math.min(i + BLOCK_SIZE, v.length);
        const isFull = end - i === BLOCK_SIZE;
        let blkHash=isFull?proven?.[blkIdx]:undefined;
        if (isFull&&blkHash===undefined) {
          const checkCand = (cand: { arr: readonly unknown[]; fullBlocks: readonly string[] }): string | undefined => {
            if (blkIdx >= cand.fullBlocks.length) return undefined;
            const pArr = cand.arr;
            if (v[i] !== pArr[i] || v[end - 1] !== pArr[end - 1]) return undefined;
            for (let j = i + 1; j < end - 1; j++) {
              if (v[j] !== pArr[j]) return undefined;
            }
            return cand.fullBlocks[blkIdx];
          };
          if (lastHint) blkHash = checkCand(lastHint);
          if (blkHash === undefined) {
            for (let r = recentArrayBlocks.length - 1; r >= 0; r--) {
              const cand = recentArrayBlocks[r];
              if (cand === lastHint) continue;
              blkHash = checkCand(cand);
              if (blkHash !== undefined) {
                lastHint = cand;
                break;
              }
            }
          }
        }
        if (blkHash === undefined) {
          const parts = new Array<string>(end - i);
          for (let j = i; j < end; j++) {
            const item = v[j];
            parts[j - i] = item !== null && typeof item === 'object' && verifiedFrozen.has(item)
              ? (hashCache.get(item) ?? merkleHashSync(item))
              : merkleHashSync(item);
          }
          blkHash = cachedBlockDigestSync('blk:' + parts.join(','));
        }
        blocks.push(blkHash);
        if (isFull) fullBlocks.push(blkHash);
      }
      if (verifiedFrozen.has(v) && fullBlocks.length > 0) {
        provenArrayPrefix.set(v,fullBlocks);
        recentArrayBlocks.push({ arr: v, fullBlocks });
        if (recentArrayBlocks.length > 32) recentArrayBlocks.shift();
      }
      digest = sha256Sync('arr:' + v.length + ':' + blocks.join(','));
    }
  } else {
    const rec = v as Record<string, unknown>;
    const rawKeys = Object.keys(rec);
    let hasObjectChild = false;
    if (rawKeys.length >= 2 && rawKeys.length <= 16) {
      for (const k of rawKeys) {
        const child = rec[k];
        if (child !== null && typeof child === 'object') {
          hasObjectChild = true;
          break;
        }
      }
    }
    if (!hasObjectChild && rawKeys.length <= 16) {
      digest = sha256Sync(fastCanonicalString(rec));
    } else if (rawKeys.length > OBJ_BLOCK) {
      let matchedCand: (typeof recentObjBlocks)[number] | undefined;
      for (let r = recentObjBlocks.length - 1; r >= 0; r--) {
        const cand = recentObjBlocks[r];
        if (cand.rawKeys.length !== rawKeys.length) continue;
        if (rawKeys[0] !== cand.rawKeys[0] || rawKeys[rawKeys.length - 1] !== cand.rawKeys[cand.rawKeys.length - 1]) continue;
        let sameOrder = true;
        for (let i = 1; i < rawKeys.length - 1; i++) {
          if (rawKeys[i] !== cand.rawKeys[i]) {
            sameOrder = false;
            break;
          }
        }
        if (sameOrder) {
          matchedCand = cand;
          break;
        }
      }
      const sortedKeys = matchedCand ? matchedCand.sortedKeys : rawKeys.slice().sort(cmp);
      const blocks: string[] = [];
      const fullBlocks: string[] = [];
      let lastHint = matchedCand;
      for (let i = 0; i < sortedKeys.length; i += OBJ_BLOCK) {
        const end = Math.min(i + OBJ_BLOCK, sortedKeys.length);
        const isFull = end - i === OBJ_BLOCK;
        const blkIdx = i / OBJ_BLOCK;
        let blkHash: string | undefined;
        if (isFull) {
          const checkObjCand = (cand: (typeof recentObjBlocks)[number]): string | undefined => {
            if (blkIdx >= cand.fullBlocks.length) return undefined;
            const cKeys = cand.sortedKeys;
            if (sortedKeys[i] !== cKeys[i] || sortedKeys[end - 1] !== cKeys[end - 1]) return undefined;
            for (let j = i; j < end; j++) {
              const k = sortedKeys[j];
              if (k !== cKeys[j] || rec[k] !== cand.rec[k]) return undefined;
            }
            return cand.fullBlocks[blkIdx];
          };
          if (lastHint) blkHash = checkObjCand(lastHint);
          if (blkHash === undefined) {
            for (let r = recentObjBlocks.length - 1; r >= 0; r--) {
              const cand = recentObjBlocks[r];
              if (cand === lastHint) continue;
              blkHash = checkObjCand(cand);
              if (blkHash !== undefined) {
                lastHint = cand;
                break;
              }
            }
          }
        }
        if (blkHash === undefined) {
          const parts = new Array<string>(end - i);
          for (let j = i; j < end; j++) {
            const k = sortedKeys[j];
            const child = rec[k];
            const h = child !== null && typeof child === 'object' && verifiedFrozen.has(child)
              ? (hashCache.get(child) ?? merkleHashSync(child))
              : merkleHashSync(child);
            parts[j - i] = k + ':' + h;
          }
          blkHash = cachedBlockDigestSync('oblk:' + parts.join('|'));
        }
        blocks.push(blkHash);
        if (isFull) fullBlocks.push(blkHash);
      }
      if (verifiedFrozen.has(rec) && fullBlocks.length > 0) {
        recentObjBlocks.push({ rec, rawKeys, sortedKeys, fullBlocks });
        if (recentObjBlocks.length > 32) recentObjBlocks.shift();
      }
      digest = sha256Sync('objM:' + sortedKeys.length + ':' + blocks.join(','));
    } else {
      const keys = rawKeys.sort(cmp);
      const parts = new Array<string>(keys.length);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const child = rec[k];
        const h = child !== null && typeof child === 'object' && verifiedFrozen.has(child)
          ? (hashCache.get(child) ?? merkleHashSync(child))
          : merkleHashSync(child);
        parts[i] = k + ':' + h;
      }
      digest = sha256Sync('obj:' + parts.join('|'));
    }
  }
  if (v !== null && typeof v === 'object' && verifiedFrozen.has(v)) {
    hashCache.set(v, digest);
  }
  return digest;
}

export async function merkleHash(v: unknown): Promise<string> {
  return merkleHashSync(v);
}
