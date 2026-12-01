"""Exact unsigned candidate validation; no signing or publishing."""
import hashlib,json,pathlib,re,subprocess,sys,zipfile,os,shutil,xml.etree.ElementTree as E
root=pathlib.Path(sys.argv[1]);tool=sys.argv[2];p=json.loads(sys.argv[3]);sdk=pathlib.Path(os.environ.get('ANDROID_SDK_ROOT') or os.environ['ANDROID_HOME'])/'build-tools/36.0.0'
def run(*args):return subprocess.check_output([str(a) for a in args],text=True,stderr=subprocess.STDOUT)
def sha(b):return hashlib.sha256(b).hexdigest()
def files(path):return {x.relative_to(path).as_posix():sha(x.read_bytes()) for x in path.rglob('*') if x.is_file()}
def archive(path,prefix,web):
 with zipfile.ZipFile(path) as z:
  assert z.testzip() is None and len(z.namelist())==len(set(z.namelist()))
  assert all(not n.startswith('/') and '..' not in pathlib.PurePosixPath(n).parts for n in z.namelist())
  assert not any(re.match(r'META-INF/[^/]+\.(SF|RSA|DSA|EC)$',n,re.I) for n in z.namelist())
  entries={n:sha(z.read(n)) for n in z.namelist() if not n.endswith('/')}
  public={n[len(prefix):]:h for n,h in entries.items() if n.startswith(prefix)}
  assert set(public)-set(web)<={'cordova.js','cordova_plugins.js'}
  assert all(public.get(n)==h for n,h in web.items())
  return entries
rows=[]
for name in ('first','second'):
 d=root/name;web=files(d/'web');web.pop('railway-sw.js');out=d/'android/app/build/outputs';apk=out/'apk/release/app-release-unsigned.apk';aab=out/'bundle/release/app-release.aab'
 b=run(sdk/'aapt','dump','badging',apk);assert "package: name='"+p['appId']+"'" in b;assert "versionCode='"+str(p['versionCode'])+"'" in b;assert "versionName='"+p['versionName']+"'" in b
 perm=run(sdk/'aapt','dump','permissions',apk);assert not re.search(r'BILLING|AD_ID|ACCESS_ADSERVICES|GET_ACCOUNTS|READ_CONTACTS|ACCESS_FINE_LOCATION|ACCESS_COARSE_LOCATION|CAMERA|RECORD_AUDIO|READ_PHONE_STATE|READ_SMS|SEND_SMS|MANAGE_EXTERNAL_STORAGE|REQUEST_INSTALL_PACKAGES',perm,re.I)
 result=subprocess.run([str(sdk/'apksigner'),'verify',str(apk)],capture_output=True,text=True);assert result.returncode!=0 and 'DOES NOT VERIFY' in result.stderr+result.stdout
 run(sdk/'zipalign','-c','-v','4',apk);run('java','-jar',tool,'validate','--bundle='+str(aab))
 m=E.fromstring(run('java','-jar',tool,'dump','manifest','--bundle='+str(aab),'--module=base'));ns='{http://schemas.android.com/apk/res/android}'
 assert m.get('package')==p['appId'] and m.get(ns+'versionCode')==str(p['versionCode']) and m.get(ns+'versionName')==p['versionName']
 a=m.find('application');assert a.get(ns+'allowBackup')=='false' and a.get(ns+'usesCleartextTraffic')=='false' and a.get(ns+'debuggable','false')=='false'
 rows.append({'web':web,'apk':archive(apk,'assets/public/',web),'aab':archive(aab,'base/assets/public/',web),'apkSha256':sha(apk.read_bytes()),'aabSha256':sha(aab.read_bytes())})
report={'schemaVersion':1,'scope':'unsigned candidate only','sourceCommit':run('git','rev-parse','HEAD').strip(),'identity':p,'sameRunnerTwoBuilds':rows[0]==rows[1],'runs':rows,'productionAccepted':False}
(root/'verification.json').write_text(json.dumps(report,indent=2)+'\n')
assert rows[0]==rows[1],'Unsigned rebuild differs; evidence retained, no reproducibility claim'
out=root/'artifacts';out.mkdir();base=root/'first/android/app/build/outputs'
for src,name in [(base/'apk/release/app-release-unsigned.apk','railway-UNSIGNED.apk'),(base/'bundle/release/app-release.aab','railway-UNSIGNED.aab'),(root/'verification.json','verification.json')]:shutil.copyfile(src,out/name)
(out/'MANIFEST.sha256').write_text(''.join(sha(x.read_bytes())+'  '+x.name+'\n' for x in sorted(out.iterdir())))
print('C43_UNSIGNED_CANDIDATE VERIFIED; NOT SIGNED OR RELEASE APPROVED')
