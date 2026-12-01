import { describe, expect, it } from 'vitest';
import { computeBlockSha256s, sha256Hex } from '../src/rail/regions/contracts';
import { MemoryRegionStorageBackend } from '../src/rail/regions/storage';
import { VerifiedInstalledPMTilesSource } from '../src/rail/regions/pmtiles-range-source';
import { digestCommittedRanges } from '../src/rail/regions/committed-hash';

async function fixture(size = 2 * 1024 * 1024 + 123) {
  const bytes = new Uint8Array(size);
  for (let i=0;i<size;i++) bytes[i] = i % 251;
  bytes.set(new TextEncoder().encode('PMTiles'));
  const backend = new MemoryRegionStorageBackend();
  await backend.writeStagingAsset('stage', bytes);
  await backend.promoteStagedAsset('stage','asset');
  const options = {versionKey:'v1', archiveId:'fixture',backend,committedKey:'asset',
    expectedByteLength:size,expectedSha256:await sha256Hex(bytes),
    blockSha256s:await computeBlockSha256s(bytes)};
  return {bytes,backend,options};
}
describe('MAP-06 installed archive range integrity',()=>{
  it('batches cross-block reads at 1 MiB and returns exact bytes',async()=>{
    const {bytes,options}=await fixture();
    const source=new VerifiedInstalledPMTilesSource(options);
    const offset=19, length=2*1024*1024;
    const result=await source.getBytes(offset,length);
    expect(new Uint8Array(result.data)).toEqual(bytes.subarray(offset,offset+length));
    expect(source.getTelemetry().maxBackingRangeReadBytes).toBeLessThanOrEqual(1024*1024);
    expect(source.getTelemetry().fullArchiveLoadedInMemory).toBe(false);
  });
  it('does not return data after a cancellation during backing read',async()=>{
    const {backend,options}=await fixture(40000);
    const controller=new AbortController();
    backend.setFaultHooks({onBeforeCommittedRead:()=>controller.abort()});
    const source=new VerifiedInstalledPMTilesSource(options);
    await expect(source.getBytes(0,100,controller.signal)).rejects.toMatchObject({name:'AbortError'});
    expect(source.getTelemetry().corrupted).toBe(false);
    expect(source.getTelemetry().rangeReadCount).toBe(0);
  });
  it('fails closed on same-length corruption',async()=>{
    const {backend,options}=await fixture(40000);
    const source=new VerifiedInstalledPMTilesSource(options);
    backend.injectCommittedCorruption('asset','flip_byte');
    await expect(source.getBytes(0,100)).rejects.toThrow('BLOCK_SHA256_MISMATCH');
    await expect(source.getBytes(20000,100)).rejects.toThrow('CORRUPTED_INVALIDATED');
  });
  it('full audit retains SHA and verifies block table, reports single small-buffer use',async()=>{
    const {options}=await fixture(40000);
    const source=new VerifiedInstalledPMTilesSource({...options,blockSha256s:options.blockSha256s.map((v,i)=>i===0?'1'.repeat(64):v)});
    expect(await source.verifyIntegrity()).toMatchObject({ok:false});
    expect(source.getTelemetry().fullArchiveLoadedInMemory).toBe(true);
    expect(source.getTelemetry().corrupted).toBe(true);
  });
  it('valid small-archive audit reports its actual full-buffer behavior',async()=>{
    const {options}=await fixture(40000);
    const source=new VerifiedInstalledPMTilesSource(options);
    expect(await source.verifyIntegrity()).toEqual({ok:true});
    expect(source.getTelemetry().fullArchiveLoadedInMemory).toBe(true);
  });
  it('large full audit never calls readCommittedAll and preserves standard digest',async()=>{
    const {backend,options}=await fixture();
    backend.readCommittedAll=async()=>{throw new Error('unbounded read forbidden')};
    const source=new VerifiedInstalledPMTilesSource(options);
    expect(await source.verifyIntegrity()).toEqual({ok:true});
    expect(source.getTelemetry().fullArchiveLoadedInMemory).toBe(false);
    expect(source.getTelemetry().maxBackingRangeReadBytes).toBeLessThanOrEqual(1024*1024);
  });
  it('full digest independently rejects wrong SHA even with correct block table',async()=>{
    const {options}=await fixture(40000);
    const source=new VerifiedInstalledPMTilesSource({...options,expectedSha256:'f'.repeat(64)});
    expect(await source.verifyIntegrity()).toMatchObject({ok:false,reason:expect.stringContaining('SHA256_MISMATCH')});
  });
  it('incremental digest matches WebCrypto across block and SHA padding boundaries',async()=>{
    for(const size of [1,55,56,63,64,65,16383,16384,16385,1048576+65]) {
      const {bytes}=await fixture(size<7?7:size);
      const input=bytes.subarray(0,size);
      const actual=await digestCommittedRanges({byteLength:size,blockSizeBytes:16384,
        read:async (offset,length)=>input.slice(offset,offset+length).buffer as ArrayBuffer});
      expect(actual).toEqual(await sha256Hex(input));
    }
  });
  it('short reads fail without accepting partial digest',async()=>{
    await expect(digestCommittedRanges({byteLength:10,read:async()=>new ArrayBuffer(9)})).rejects.toThrow('SHORT_COMMITTED_HASH_READ');
  });
  it('rejects invalid block and range limits before storage IO',async()=>{
    const {options}=await fixture(40000);
    expect(()=>new VerifiedInstalledPMTilesSource({...options,blockSizeBytes:0})).toThrow();
    expect(()=>new VerifiedInstalledPMTilesSource({...options,maxSingleRangeBytes:Infinity})).toThrow();
    expect(()=>new VerifiedInstalledPMTilesSource({...options,blockSha256s:options.blockSha256s.map(()=> 'bad')})).toThrow();
  });
  it('checks external invalidation after async hashing',async()=>{
    const {options}=await fixture(40000);
    let checks=0;
    const source=new VerifiedInstalledPMTilesSource({...options,isExternallyInvalidated:()=>++checks>1?'external':null});
    await expect(source.getBytes(0,100)).rejects.toThrow('CORRUPTED_INVALIDATED');
    expect(source.getTelemetry().rangeReadCount).toBe(0);
  });
});
