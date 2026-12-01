"""Collect actual cached Maven POM chains and embedded notice evidence, not clearance."""
import hashlib,json,os,pathlib,sys,xml.etree.ElementTree as ET,zipfile
p=pathlib.Path(sys.argv[1]);data=json.loads(p.read_text());cache=pathlib.Path(os.environ.get("GRADLE_USER_HOME",str(pathlib.Path.home()/".gradle")))/"caches/modules-2/files-2.1"
def safe(s):return isinstance(s,str) and bool(s) and "/" not in s and "\\" not in s and s not in (".","..")
def sha(b):return hashlib.sha256(b).hexdigest()
def files(coord,pattern):
 return sorted((cache.joinpath(*coord)).glob(pattern)) if all(safe(s) for s in coord) else []
def pom_chain(coord,seen=(),depth=0):
 if depth>=12 or coord in seen:return [{"coordinate":":".join(coord),"status":"CYCLE_OR_DEPTH_LIMIT"}]
 rows=[]
 for pom in files(coord,"*/*.pom"):
  b=pom.read_bytes()
  try:
   root=ET.fromstring(b)
   for e in root.iter():e.tag=e.tag.rsplit("}",1)[-1]
   declared=[{"name":l.findtext("name"),"url":l.findtext("url")} for l in root.findall("licenses/license")]
   parent=root.find("parent"); parent_coord=None if parent is None else tuple(parent.findtext(k) or "" for k in ("groupId","artifactId","version"))
   rows.append({"coordinate":":".join(coord),"file":pom.name,"sha256":sha(b),"declared":declared,"parent":parent_coord,"parentEvidence":pom_chain(parent_coord,seen+(coord,),depth+1) if parent_coord and not declared else []})
  except ET.ParseError:rows.append({"coordinate":":".join(coord),"file":pom.name,"sha256":sha(b),"parseError":True})
 return rows or [{"coordinate":":".join(coord),"status":"POM_NOT_CACHED"}]
def inherited(rows):return any(x.get("declared") or inherited(x.get("parentEvidence",[])) for x in rows)
def artifact_notices(a):
 coord=(a["group"],a["name"],a["version"]);matches=[]
 for f in files(coord,"*/*"):
  if f.is_file() and f.name==a["file"] and f.stat().st_size==a["bytes"]:
   with f.open("rb") as stream:
    if hashlib.file_digest(stream,"sha256").hexdigest()==a["sha256"]:matches.append(f)
 if not matches:return {"artifact":a["artifact"],"sha256":a["sha256"],"status":"EXACT_CACHED_ARTIFACT_NOT_FOUND","notices":[]}
 notices=[]
 try:
  with zipfile.ZipFile(matches[0]) as z:
   for info in z.infolist():
    basename=pathlib.PurePosixPath(info.filename).name.upper()
    if not info.is_dir() and basename.startswith(("LICENSE","LICENCE","NOTICE","COPYING")) and info.file_size<=1048576 and len(notices)<128:
     b=z.read(info);h=sha(b);dest=p.parent/"native-notice-evidence";dest.mkdir(exist_ok=True);(dest/(h+".txt")).write_bytes(b);notices.append({"entry":info.filename,"sha256":h,"bytes":len(b)})
 except (zipfile.BadZipFile,OSError,RuntimeError):return {"artifact":a["artifact"],"sha256":a["sha256"],"status":"ARCHIVE_UNREADABLE_REVIEW_REQUIRED","notices":notices}
 return {"artifact":a["artifact"],"sha256":a["sha256"],"status":"EVIDENCE_ONLY_REVIEW_REQUIRED","notices":notices}
rows=[]
for coord in sorted({(a["group"],a["name"],a["version"]) for a in data["artifacts"]}):
 poms=pom_chain(coord);status="DECLARED_REVIEW_REQUIRED" if any(x.get("declared") for x in poms) else "INHERITED_CANDIDATE_REVIEW_REQUIRED" if inherited(poms) else "UNRESOLVED_OR_INHERITED_REVIEW_REQUIRED"
 rows.append({"coordinate":":".join(coord),"poms":poms,"status":status})
out={"scope":"actual QA resolved runtime, cached POM/embedded notice evidence only; no clearance","coordinates":rows,"resolvedArtifacts":len(data["artifacts"]),"artifactNoticeEvidence":[artifact_notices(a) for a in data["artifacts"]],"productionAccepted":False}
p.with_name("r51-native-pom-licenses.json").write_text(json.dumps(out,indent=2)+"\n")
bom={"bomFormat":"CycloneDX","specVersion":"1.5","version":1,"metadata":{"component":{"type":"application","name":"railway-android-debug-qa"},"properties":[{"name":"railway:productionAccepted","value":"false"}]},"components":[{"type":"library","bom-ref":r["coordinate"],"name":r["coordinate"].split(":")[1],"version":r["coordinate"].split(":")[2],"group":r["coordinate"].split(":")[0],"properties":[{"name":"railway:licenseReview","value":r["status"]}]} for r in rows]}
p.with_name("r51-native-qa.cdx.json").write_text(json.dumps(bom,indent=2)+"\n")
print("C41_NATIVE_POM "+json.dumps({"coordinates":len(rows),"declared":sum(r["status"]=="DECLARED_REVIEW_REQUIRED" for r in rows),"inheritedCandidates":sum(r["status"]=="INHERITED_CANDIDATE_REVIEW_REQUIRED" for r in rows),"unresolved":sum(r["status"]=="UNRESOLVED_OR_INHERITED_REVIEW_REQUIRED" for r in rows),"noticeEntries":sum(len(a["notices"]) for a in out["artifactNoticeEvidence"]),"releaseAccepted":False}))
