"""Genuine Planetiler synthetic C03/C04 graph/tile correspondence check.

Fixed synthetic fixture only. Uses the archived C03 graph builder and C04
schema without substituting them for MAP-05. Requires local pinned Planetiler
JAR, Java and osmium. Outputs aggregate evidence, no real-world data.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import struct
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from audit_offline_pmtiles import audit_payloads, directory, _decode, _read, _fields, _packed, inspect_mvt
from verify_offline_pmtiles import inspect_header, HEADER_BYTES

ROOT=Path(__file__).resolve().parents[2]
C04=ROOT/"verification/railway/c04-fix-01"
sys.path.insert(0,str(C04))
from c03_topology_builder import build_c03_topology_from_records, compute_canonical_graph_sha256

JAR_SHA="f310bd0413e2e4512b27f4046d418664e8e1d3bf31603c2a70e23de06c167e4d"
ZOOM=14
X=8000
Y=7000
REGION="synthetic-map06"
STYLE="c04-rail-style-v1"
SCHEMA=C04/"c04_tile_pipeline/railway_basemap_schema.yml"

def sha(path):
    digest=hashlib.sha256()
    with path.open("rb") as f:
        while b:=f.read(1024*1024): digest.update(b)
    return digest.hexdigest()

def ll(x,y,z):
    n=2**z
    return [round(x/n*360-180,7),round(math.degrees(math.atan(math.sinh(math.pi*(1-2*y/n)))),7)]

def project(lon,lat,z,x,y,extent):
    n=2**z
    return (((lon+180)/360*n-x)*extent,
            ((1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n-y)*extent)

def tile_id(z,x,y):
    if not 0<=z<=16 or not (0<=x<2**z and 0<=y<2**z): raise ValueError("bad tile")
    d=0;s=2**z//2
    while s:
        rx=int(bool(x&s));ry=int(bool(y&s))
        d+=s*s*((3*rx)^ry)
        if not ry:
            if rx: x=s-1-x;y=s-1-y
            x,y=y,x
        s//=2
    return (4**z-1)//3+d

def read_tile(path,z,x,y):
    tid=tile_id(z,x,y)
    with path.open("rb") as f:
        h=f.read(HEADER_BYTES)
        inspect_header(h,path.stat().st_size)
        v=struct.unpack_from("<11Q",h,8)
        root,_,leaves,tiles=[(v[i],v[i+1]) for i in range(0,8,2)]
        def search(section,offset,length,depth):
            entries=directory(_decode(_read(f,offset,length,*section),h[97]))
            found=next((e for e in reversed(entries) if e[0]<=tid),None)
            if found is None:return None
            start,run,n,o=found
            if run==0:
                if depth:raise ValueError("nested leaf")
                return search(leaves,o,n,depth+1)
            if tid>=start+run:return None
            return _decode(_read(f,o,n,*tiles),h[98])
        return search(root,0,root[1],0)

def line_parts(values):
    # Structure is checked by inspect_mvt before this decoder.
    p=0;x=y=0;parts=[];current=[]
    while p<len(values):
        c=values[p];p+=1
        k=c&7;n=c>>3
        if k not in (1,2):raise ValueError("nonline command")
        if k==1:
            if current:parts.append(current)
            current=[]
        for _ in range(n):
            a,b=values[p:p+2];p+=2
            x+=(a>>1)^-(a&1);y+=(b>>1)^-(b&1)
            current.append((x,y))
    if current:parts.append(current)
    return parts

def rail_lines(raw):
    inspect_mvt(raw)
    lines=[];extent=None
    for _,_,layer in _fields(raw):
        fs=list(_fields(layer))
        name=next(v for k,w,v in fs if k==1).decode()
        if name!="transportation":continue
        extent=next(v for k,w,v in fs if k==5)
        keys=[v.decode() for k,w,v in fs if k==3]
        values=[list(_fields(v))[0] for k,w,v in fs if k==4]
        for k,w,feature in fs:
            if k!=2:continue
            fields=list(_fields(feature))
            tags=[n for f,t,v in fields if f==2 for n in _packed(v)]
            attrs={keys[tags[i]]:values[tags[i+1]] for i in range(0,len(tags),2)}
            if attrs.get("kind")!=(1,2,b"railway"):continue
            if next(v for f,t,v in fields if f==3)!=2:raise ValueError("nonline railway feature")
            geom=[n for f,t,v in fields if f==4 for n in _packed(v)]
            lines.extend(line_parts(geom))
    if not lines:raise ValueError("rail line missing from sampled tile")
    return extent,lines

def segment_distance(point,a,b):
    dx=b[0]-a[0];dy=b[1]-a[1]
    d=dx*dx+dy*dy
    t=max(0,min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/d)) if d else 0
    return math.hypot(point[0]-a[0]-t*dx,point[1]-a[1]-t*dy)

def max_vertex_distance(lines,other):
    segments=[(a,b) for l in other for a,b in zip(l,l[1:])]
    if not segments:raise ValueError("empty geometry")
    return max(min(segment_distance(p,a,b) for a,b in segments) for l in lines for p in l)

def make_fixture(path, geographic_context=False):
    osm=ET.Element("osm",version="0.6",generator="railway-map06-synthetic")
    coords=[ll(X+.25,Y+.65,ZOOM),ll(X+.5,Y+.38,ZOOM),ll(X+.75,Y+.65,ZOOM)]
    records=[]
    for i,(lon,lat) in enumerate(coords,1):
        tags={"railway":"station","name":f"Fixture {i}"} if i in (1,3) else {}
        node=ET.SubElement(osm,"node",id=str(i),version="1",lon=str(lon),lat=str(lat),timestamp="2026-01-01T00:00:00Z")
        for k,v in tags.items():ET.SubElement(node,"tag",k=k,v=v)
        records.append({"type":"node","id":i,"lon":lon,"lat":lat,"tags":tags})
    tags={"railway":"rail","usage":"main","gauge":"1676","electrified":"no","access":"yes","name":"Fixture rail"}
    way=ET.SubElement(osm,"way",id="100",version="1",timestamp="2026-01-01T00:00:00Z")
    for i in range(1,4):ET.SubElement(way,"nd",ref=str(i))
    for k,v in tags.items():ET.SubElement(way,"tag",k=k,v=v)
    records.append({"type":"way","id":100,"node_refs":[1,2,3],"tags":tags})
    if geographic_context:
        # Separate fictional MAP-07 context; never add these features to the
        # authoritative railway graph. Preserve the MAP-06 default fixture bytes.
        next_node=1000
        next_way=2000
        def node_at(x,y,tags=None):
            nonlocal next_node
            nid=next_node;next_node+=1
            lon,lat=ll(X+x,Y+y,ZOOM)
            node=ET.Element("node",id=str(nid),version="1",lon=str(lon),lat=str(lat),timestamp="2026-01-01T00:00:00Z")
            for k,v in (tags or {}).items():ET.SubElement(node,"tag",k=k,v=v)
            # OSM PBF order: nodes precede ways.
            osm.insert(next(i for i,e in enumerate(osm) if e.tag=="way"),node)
            return nid
        def feature(points,tags,closed=False):
            nonlocal next_way
            refs=[node_at(x,y) for x,y in points]
            if closed:refs.append(refs[0])
            w=ET.SubElement(osm,"way",id=str(next_way),version="1",timestamp="2026-01-01T00:00:00Z");next_way+=1
            for nid in refs:ET.SubElement(w,"nd",ref=str(nid))
            for k,v in tags.items():ET.SubElement(w,"tag",k=k,v=v)
        feature([(.03,.04),(.42,.04),(.39,.32),(.04,.42)],{"landuse":"forest"},True)
        feature([(.62,.06),(.94,.06),(.93,.35),(.67,.31)],{"leisure":"park"},True)
        feature([(.08,.49),(.22,.49),(.22,.89),(.08,.89)],{"landuse":"residential"},True)
        feature([(.58,.76),(.96,.73),(.95,.96),(.60,.95)],{"natural":"water","name":"Fixture Lake"},True)
        feature([(.04,.32),(.31,.29),(.55,.52),(.91,.69)],{"waterway":"river","name":"Fixture River"})
        feature([(.48,.06),(.51,.22),(.60,.42)],{"waterway":"stream"})
        feature([(.04,.52),(.44,.56),(.96,.49)],{"highway":"primary","name":"Fixture Road"})
        feature([(.21,.08),(.27,.44),(.36,.94)],{"highway":"residential"})
        node_at(.17,.78,{"place":"town","name":"Fixture Town","population":"2000"})
        node_at(.83,.21,{"place":"village","name":"Fixture Village","population":"200"})
        node_at(.47,.16,{"place":"city","name":"Fixture City","population":"10000"})
    ET.ElementTree(osm).write(path,encoding="utf-8",xml_declaration=True)
    # Full containing tile extent, not an actual Indian boundary.
    west,north=ll(X,Y,ZOOM);east,south=ll(X+1,Y+1,ZOOM)
    return records,[west,south,east,north]

def run(jar,java,osmium,export_dir=None,geographic_context=False):
    if sha(jar)!=JAR_SHA:raise ValueError("pinned Planetiler JAR digest mismatch")
    with tempfile.TemporaryDirectory(prefix="map06-synthetic-") as temp:
        d=Path(temp);xml=d/"fixture.osm";pbf=d/"fixture.osm.pbf"
        records,bounds=make_fixture(xml,geographic_context)
        subprocess.run([osmium,"cat",str(xml),"-o",str(pbf)],check=True,timeout=60)
        bundle=build_c03_topology_from_records(records,region_id=REGION,
            source_sha256=sha(pbf),extra_quality_flags=["SYNTHETIC_NOT_REAL_DATA"],
            allow_spatial_ranking=False)
        graph=bundle["graphPack"]
        graph_sha=compute_canonical_graph_sha256(graph)
        if graph_sha!=graph["graphSha256"] or not graph["edges"]:raise ValueError("invalid fixture graph")
        reports=[];semantic=[]
        for n in range(2):
            out=d/f"fixture-{n}.pmtiles"
            subprocess.run([java,"-Xmx1g","-jar",str(jar),"generate-custom",
                f"--schema={SCHEMA}",f"--osm_path={pbf}",f"--output={out}",
                "--bounds="+",".join(map(str,bounds)),"--minzoom=12","--maxzoom=14",
                "--exclude_layers=boundary","--download=false","--threads=2",
                "--nodemap_type=sparsearray","--nodemap_storage=ram",
                f"--tmpdir={d/f'work-{n}'}"],check=True,timeout=180)
            with out.open("rb") as f:info=inspect_header(f.read(HEADER_BYTES),out.stat().st_size)
            manifest={"schemaVersion":1,"regionId":REGION,"graphSha256":graph_sha,
                "styleVersion":STYLE,"boundaryLayersExcluded":True,"syntheticOnly":True,
                "attribution":"Synthetic fixture","pmtilesFile":out.name,"pmtilesBytes":out.stat().st_size,
                "pmtilesSha256":sha(out),"minZoom":12,"maxZoom":14,"bounds":bounds}
            report=audit_payloads(out,manifest,expected_region=REGION,expected_graph_sha=graph_sha,
                expected_style=STYLE,expected_partition={"regionId":REGION,"graphSha256":graph_sha,
                "pmtilesSha256":manifest["pmtilesSha256"]})
            samples=[];max_error=0
            for z in (12,13,14):
                x=X>>(ZOOM-z);y=Y>>(ZOOM-z)
                raw=read_tile(out,z,x,y)
                if raw is None:raise ValueError("expected synthetic tile missing")
                if geographic_context:
                    required={"landuse","water","waterway","transportation","place","poi_rail"}
                    counts=inspect_mvt(raw)
                    if not required.issubset({k for k,v in counts.items() if v>0}):
                        raise ValueError(f"MAP-07 context missing at zoom {z}: {counts}")
                extent,lines=rail_lines(raw)
                expected=[[project(lon,lat,z,x,y,extent) for lon,lat in edge["geometry"]] for edge in graph["edges"]]
                error=max(max_vertex_distance(expected,lines),max_vertex_distance(lines,expected))
                # Synthetic line is unclipped and the bend survives simplification.
                if error>4:raise ValueError(f"fixture geometry mismatch at zoom {z}: {error}")
                max_error=max(max_error,error)
                samples.append((z,hashlib.sha256(raw).hexdigest()))
            if n==0 and export_dir is not None:
                export_dir.mkdir(parents=True,exist_ok=True)
                shutil.copyfile(out,export_dir/"fixture.pmtiles")
                region_manifest={**bundle["regionManifest"],"tilesSha256":manifest["pmtilesSha256"],"attribution":"Synthetic fixture — not real geography"}
                tile_manifest={**manifest,"sourceUrl":"urn:railway:map06:synthetic-fixture","sourcePbfBytes":pbf.stat().st_size,
                    "sourcePbfSha256":sha(pbf),"planetilerVersion":"v0.10.2","schemaYamlSha256":sha(SCHEMA),
                    "pmtilesFile":"fixture.pmtiles","buildDurationSeconds":None}
                (export_dir/"bundle.json").write_text(json.dumps({"graphPack":graph,"regionManifest":region_manifest,"tileBuildManifest":tile_manifest},sort_keys=True),encoding="utf-8")
            reports.append({"archiveSha256":report["sha256"],"bytes":report["bytes"],
                "addressedTiles":report["addressedTiles"],"uniqueTileBlobs":report["uniqueTileBlobs"],
                "maxSampleVertexErrorTileUnits":round(max_error,4)})
            semantic.append(samples)
        if semantic[0]!=semantic[1]:raise ValueError("sample decoded tile bytes nondeterministic")
        return {"mode":"GENUINE_PLANETILER_SYNTHETIC_ONLY","planetilerSha256":JAR_SHA,
            "graphSha256":graph_sha,"graphEdges":len(graph["edges"]),"graphStations":len(graph["stations"]),"geographicContext":geographic_context,
            "sourcePbfSha256":sha(pbf),"schemaSha256":sha(SCHEMA),"sampleZooms":[12,13,14],
            "syntheticSampleGeometryPassed":True,"sampleTileBytesDeterministic":True,
            "archiveBytesDeterministic":reports[0]["archiveSha256"]==reports[1]["archiveSha256"],
            "runs":reports,"realMap05Integrated":False,"releaseAllowed":False}

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--jar",required=True,type=Path)
    p.add_argument("--java",default="java")
    p.add_argument("--osmium",default="osmium")
    p.add_argument("--export-dir",type=Path,default=None,help="Export audited synthetic archive and matching manifests for local browser QA only")
    p.add_argument("--geographic-context",action="store_true",help="MAP-07 fictional basemap context only; preserves default MAP-06 fixture")
    a=p.parse_args()
    print(json.dumps(run(a.jar,a.java,a.osmium,a.export_dir,a.geographic_context),sort_keys=True))
