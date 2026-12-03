"""Bounded PMTiles v3 directory and MVT structural audit for MAP-06.

Restricted project profile: gzip/none, one leaf level, explicit layer allowlist,
MVT v2, nonempty point/line/polygon geometry. Not a topology, rights or release
certificate. No geography emitted. Large partitions must be subdivided.
"""
import hashlib
import json
import os
from pathlib import Path
import struct
import zlib
from collections import Counter
from verify_offline_pmtiles import inspect_header, verify_archive, HEADER_BYTES

MAX_COMPRESSED = 4 * 1024 * 1024
MAX_DECODED = 8 * 1024 * 1024
MAX_DIRECTORY_ENTRIES = 100_000
MAX_TOTAL_ENTRIES = 500_000
MAX_DIRECTORIES = 4096
MAX_FIELDS = 250_000
MAX_GEOMETRY_VALUES = 250_000
MAX_LAYERS = 32
MAX_TOTAL_DECODED = 2 * 1024**3
LAYERS = frozenset(("landuse","water","waterway","transportation","place","poi_rail"))

def _var(buf,p):
    value=0
    for i in range(10):
        if p>=len(buf): raise ValueError("truncated varint")
        b=buf[p];p+=1
        if i==9 and b>1: raise ValueError("varint overflow")
        value|=(b&127)<<(7*i)
        if b<128: return value,p
    raise ValueError("varint overflow")

def _decode(buf,compression):
    if len(buf)>MAX_COMPRESSED: raise ValueError("compressed budget exceeded")
    if compression==1: return buf
    if compression!=2: raise ValueError("unsupported compression")
    try:
        d=zlib.decompressobj(16+zlib.MAX_WBITS)
        out=d.decompress(buf,MAX_DECODED+1)
        if len(out)>MAX_DECODED or d.unconsumed_tail:
            raise ValueError("decoded budget exceeded")
        if not d.eof or d.unused_data:
            raise ValueError("invalid or concatenated gzip")
        return out
    except zlib.error as exc:
        raise ValueError("invalid gzip") from exc

def _read(f,offset,length,base,span):
    if length<=0 or length>MAX_COMPRESSED or offset<0 or offset>span or length>span-offset:
        raise ValueError("bounded section range violation")
    f.seek(base+offset)
    b=f.read(length)
    if len(b)!=length: raise ValueError("short section read")
    return b

def directory(raw):
    n,p=_var(raw,0)
    if not 0<n<=MAX_DIRECTORY_ENTRIES or n>(len(raw)-p)//4:
        raise ValueError("invalid directory count")
    ids=[];last=0
    for i in range(n):
        delta,p=_var(raw,p)
        if i and delta==0: raise ValueError("duplicate tile id")
        last+=delta
        ids.append(last)
    runs=[];lengths=[];offsets=[]
    for target in (runs,lengths):
        for _ in range(n):
            v,p=_var(raw,p);target.append(v)
    for i in range(n):
        v,p=_var(raw,p)
        if not lengths[i] or (i==0 and v==0): raise ValueError("invalid directory entry")
        offsets.append(v-1 if v else offsets[-1]+lengths[i-1])
    if p!=len(raw): raise ValueError("trailing directory bytes")
    return list(zip(ids,runs,lengths,offsets))

def _fields(buf):
    p=0;n=0
    while p<len(buf):
        n+=1
        if n>MAX_FIELDS: raise ValueError("protobuf field budget exceeded")
        tag,p=_var(buf,p);field=tag>>3;wire=tag&7
        if not 0<field<2**29: raise ValueError("invalid protobuf field")
        if wire==0:
            v,p=_var(buf,p)
        elif wire==2:
            size,p=_var(buf,p)
            if size>len(buf)-p: raise ValueError("truncated protobuf field")
            v=buf[p:p+size];p+=size
        elif wire in (1,5):
            size=8 if wire==1 else 4
            if size>len(buf)-p: raise ValueError("truncated fixed protobuf field")
            v=buf[p:p+size];p+=size
        else: raise ValueError("unsupported protobuf wire type")
        yield field,wire,v

def _packed(raw):
    p=0;out=[]
    while p<len(raw):
        v,p=_var(raw,p)
        if v>0xffffffff or len(out)>=MAX_GEOMETRY_VALUES:
            raise ValueError("packed uint32 budget exceeded")
        out.append(v)
    return out

def _geometry(kind,values):
    # Validate command grammar and parameter counts; not polygon topology.
    p=0;parts=0
    while p<len(values):
        cmd=values[p];p+=1
        n=cmd>>3
        if cmd&7!=1 or n<1 or (kind!=1 and n!=1):
            raise ValueError("invalid MoveTo")
        if 2*n>len(values)-p: raise ValueError("truncated geometry")
        p+=2*n;parts+=1
        if kind==1:
            if p!=len(values): raise ValueError("invalid point command sequence")
            continue
        if p>=len(values): raise ValueError("missing LineTo")
        cmd=values[p];p+=1;n=cmd>>3
        if cmd&7!=2 or n<(2 if kind==3 else 1) or 2*n>len(values)-p:
            raise ValueError("invalid LineTo")
        p+=2*n
        if kind==3:
            if p>=len(values) or values[p]!=15: raise ValueError("missing ClosePath")
            p+=1
    if not parts: raise ValueError("empty geometry")

def _feature(raw,keys,values):
    kind=None;tags=[];geometry=[];seen=set()
    for f,w,v in _fields(raw):
        if f==1 and w==0:
            if f in seen: raise ValueError("duplicate feature id")
            seen.add(f)
        elif f in (2,4) and w==2:
            target=tags if f==2 else geometry
            target.extend(_packed(v))
            if len(target)>MAX_GEOMETRY_VALUES: raise ValueError("feature budget exceeded")
        elif f==3 and w==0 and kind is None:
            kind=v
        else: raise ValueError("unsupported feature field")
    if kind not in (1,2,3) or len(tags)%2 or any(tags[i]>=keys or tags[i+1]>=values for i in range(0,len(tags),2)):
        raise ValueError("invalid feature type or tag references")
    _geometry(kind,geometry)

def _value(raw):
    fs=list(_fields(raw))
    if len(fs)!=1: raise ValueError("invalid MVT value")
    f,w,v=fs[0]
    if f not in (1,2,3,4,5,6,7) or w!={1:2,2:5,3:1,4:0,5:0,6:0,7:0}[f]:
        raise ValueError("invalid MVT value type")
    if f==1: v.decode("utf-8")
    if f==7 and v not in (0,1): raise ValueError("invalid bool")

def inspect_mvt(raw,allowed=LAYERS):
    counts=Counter()
    for f,w,v in _fields(raw):
        if f!=3 or w!=2 or len(counts)>=MAX_LAYERS:
            raise ValueError("unsupported tile field or layer budget")
        name=None;version=None;extent=None;keys=0;values=0;features=[]
        for k,t,a in _fields(v):
            if k==1 and t==2 and name is None: name=a.decode("utf-8")
            elif k==15 and t==0 and version is None: version=a
            elif k==5 and t==0 and extent is None: extent=a
            elif k==3 and t==2: a.decode("utf-8");keys+=1
            elif k==4 and t==2: _value(a);values+=1
            elif k==2 and t==2: features.append(a)
            else: raise ValueError("unsupported or duplicate layer field")
        if name not in allowed or name in counts or version!=2 or extent is None or not 1<=extent<=65536:
            raise ValueError("unapproved layer or invalid MVT v2 metadata")
        for feature in features: _feature(feature,keys,values)
        counts[name]=len(features)
    if not counts: raise ValueError("empty MVT")
    return counts

def audit_payloads(path, manifest, *, expected_region, expected_graph_sha, expected_style, expected_partition=None):
    # Independent MAP-05 handoff identity; no inference from filenames.
    # This generic contract must be reconciled with the final MAP-05 schema.
    if expected_partition is not None:
        required={"regionId":expected_region,"graphSha256":expected_graph_sha,
                  "pmtilesSha256":manifest.get("pmtilesSha256")}
        if type(expected_partition) is not dict or any(expected_partition.get(k)!=v for k,v in required.items()):
            raise ValueError("partition identity mismatch")
    result=verify_archive(path,manifest,expected_region=expected_region,
                          expected_graph_sha=expected_graph_sha,expected_style=expected_style)
    counts=Counter();used={};leaf_ranges=[];entries=addressed=decoded=0;previous=-1
    with Path(path).open("rb") as f:
        before=os.fstat(f.fileno())
        header=f.read(HEADER_BYTES)
        info=inspect_header(header,before.st_size)
        v=struct.unpack_from("<11Q",header,8)
        root,meta,leaves,tiles=[(v[i],v[i+1]) for i in range(0,8,2)]
        internal,compression=header[97:99]
        lo=(4**info["minZoom"]-1)//3;hi=(4**(info["maxZoom"]+1)-1)//3
        def unpack(section,offset,length,codec):
            nonlocal decoded
            raw=_decode(_read(f,offset,length,*section),codec)
            decoded+=len(raw)
            if decoded>MAX_TOTAL_DECODED: raise ValueError("total decoded budget exceeded")
            return raw
        def unique_json(pairs):
            d={}
            for k,val in pairs:
                if k in d: raise ValueError("duplicate metadata key")
                d[k]=val
            return d
        metadata=json.loads(unpack(meta,0,meta[1],internal),object_pairs_hook=unique_json,
                            parse_constant=lambda _: (_ for _ in ()).throw(ValueError("invalid JSON constant")))
        if type(metadata) is not dict or type(metadata.get("vector_layers")) is not list:
            raise ValueError("missing vector layer metadata")
        declared=set()
        for layer in metadata["vector_layers"]:
            name=layer.get("id") if type(layer) is dict else None
            if not isinstance(name,str) or name not in LAYERS or name in declared:
                raise ValueError("unapproved metadata layer")
            declared.add(name)
        if not declared: raise ValueError("empty metadata layer list")
        def visit(items,lower,upper,depth):
            nonlocal entries,addressed,previous
            for i,(tid,run,length,offset) in enumerate(items):
                next_id=items[i+1][0] if i+1<len(items) else upper
                if not lower<=tid<next_id<=upper: raise ValueError("tile id outside directory bounds")
                if run==0:
                    if depth or len(leaf_ranges)>=MAX_DIRECTORIES: raise ValueError("leaf depth or count exceeded")
                    leaf_ranges.append((offset,offset+length))
                    child=directory(unpack(leaves,offset,length,internal))
                    if child[0][0]!=tid: raise ValueError("leaf start mismatch")
                    visit(child,tid,next_id,depth+1)
                    continue
                if tid<=previous or tid+run>next_id: raise ValueError("overlapping tile runs")
                previous=tid+run-1;entries+=1;addressed+=run
                if entries>MAX_TOTAL_ENTRIES: raise ValueError("archive entry budget exceeded")
                if length>MAX_COMPRESSED or offset>tiles[1] or length>tiles[1]-offset:
                    raise ValueError("tile data range violation")
                if offset in used:
                    if used[offset]!=length: raise ValueError("conflicting tile blob length")
                else:
                    used[offset]=length
                    counts.update(inspect_mvt(unpack(tiles,offset,length,compression),declared))
        visit(directory(unpack(root,0,root[1],internal)),lo,hi,0)
        for ranges in (leaf_ranges,[(o,o+n) for o,n in used.items()]):
            ordered=sorted(ranges)
            if any(a[1]>b[0] for a,b in zip(ordered,ordered[1:])):
                raise ValueError("overlapping referenced blobs")
        if (addressed,entries,len(used))!=tuple(v[8:11]):
            raise ValueError("directory counts disagree with header")
        # Rehash the exact open handle used for decoding, in bounded chunks.
        f.seek(0);digest=hashlib.sha256();size=0
        while b:=f.read(1024*1024):
            size+=len(b)
            if size>before.st_size: raise ValueError("archive grew during audit")
            digest.update(b)
        after=os.fstat(f.fileno())
        if size!=before.st_size or before.st_mtime_ns!=after.st_mtime_ns or before.st_size!=after.st_size or digest.hexdigest()!=result["sha256"]:
            raise ValueError("archive changed during payload audit")
    return {**result,"mode":"BOUNDED_DIRECTORY_MVT_STRUCTURE_AUDIT",
            "tilePayloadsVerified":True,"payloadValidationScope":"MVT_V2_STRUCTURE_NOT_GEOGRAPHIC_TRUTH",
            "directoryEntries":entries,"uniqueTileBlobs":len(used),
            "leafDirectories":len(leaf_ranges),"decodedBytes":decoded,
            "uniqueBlobLayerFeatureCounts":dict(sorted(counts.items())),
            "maxCompressedReadBytes":MAX_COMPRESSED,"maxDecodedBlobBytes":MAX_DECODED,
            "partitionIdentityChecked":expected_partition is not None,
            "graphGeometryCorrespondenceVerified":False,"releaseAllowed":False}
