"""Build the direct-download candidate from the accompanying public sources."""
from pathlib import Path
import os,subprocess,shutil,json,hashlib,zipfile
root=Path(__file__).resolve().parent
out=root/'build-output';out.mkdir(exist_ok=False)
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def write_json(p,obj):p.write_text(json.dumps(obj,ensure_ascii=False,indent=2),encoding='utf-8')
subprocess.run(['npm.cmd' if os.name=='nt' else 'npm','run','build'],cwd=root/'app',check=True)
m=json.loads((root/'launcher/manifest.json').read_text(encoding='utf-8'))
payload=out/'payload';payload.mkdir()
for e in m['runtime']:
 source=root/'payload-template'/e['path']
 if e['path'].startswith('resources/app/dist/'):
  source=root/'app/dist'/e['path'].removeprefix('resources/app/dist/')
  if not source.is_file():raise RuntimeError('Missing compiled input: '+e['path'])
 if not source.is_file():continue
 dest=payload/e['path'];dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source,dest)
 e['bytes']=dest.stat().st_size;e['sha256']=digest(dest)
def zip_files(target,base,paths):
 with zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
  for name in sorted(paths):
   entry=zipfile.ZipInfo(name,(2026,1,1,0,0,0));entry.compress_type=zipfile.ZIP_DEFLATED;z.writestr(entry,(base/name).read_bytes())
distribution=out/'distribution';distribution.mkdir()
body=distribution/'KomaSort-body.zip'
zip_files(body,payload,[e['path'] for e in m['runtime'] if (payload/e['path']).is_file()])
m['payload']['bytes']=body.stat().st_size;m['payload']['sha256']=digest(body)
write_json(out/'manifest.json',m);write_json(distribution/'DEPENDENCIES.json',m)
compiler=Path(os.environ['SystemRoot'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
subprocess.run([str(compiler),'/nologo','/target:winexe','/platform:x64','/optimize+','/utf8output',*[f'/r:{n}.dll' for n in ['System.Windows.Forms','System.Drawing','System.Net.Http','System.IO.Compression','System.IO.Compression.FileSystem','System.Web.Extensions']],f'/resource:{out / "manifest.json"},manifest.json',f'/out:{distribution / "KomaSort-Launcher.exe"}',str(root/'launcher/Launcher.cs'),str(root/'launcher/Transfer.cs')],check=True)
shutil.copy2(root/'launcher/KomaSort-Launcher.exe.config',distribution/'KomaSort-Launcher.exe.config')
for name in ['README.md','LICENSE.txt']:shutil.copy2(root/'distribution-inputs'/name,distribution/name)
bundled=json.loads((root/'distribution-inputs/BUNDLED-DEPENDENCIES.json').read_text(encoding='utf-8'))
bundled['localAfterConsent']['runtimeBytes']=sum(e['bytes'] for e in m['runtime'])
write_json(distribution/'BUNDLED-DEPENDENCIES.json',bundled)
product=out/'KomaSort-1.0.0-candidate9-Windows-x64.zip'
zip_files(product,distribution,['KomaSort-body.zip','KomaSort-Launcher.exe','KomaSort-Launcher.exe.config','DEPENDENCIES.json','BUNDLED-DEPENDENCIES.json','README.md','LICENSE.txt'])
product.with_suffix('.zip.sha256').write_text(digest(product)+'  '+product.name+'\n',encoding='ascii')
print(digest(product),product.name)
