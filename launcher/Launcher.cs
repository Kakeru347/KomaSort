// Launcher: build with the Windows .NET Framework compiler; no NuGet or imported scripts.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

public class Package { public string name, version, file, url, sha256, integrity, kind; public long bytes; }
public class Entry { public string path, sha256; public long bytes; }
public class Manifest { public string id; public Package[] packages; public Package payload; public Entry[] runtime; }

public static class Guard {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFile(string name,uint access,uint share,IntPtr security,uint creation,uint flags,IntPtr template);
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetFileInformationByHandle(Microsoft.Win32.SafeHandles.SafeFileHandle file,int kind,ref int data,uint size);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern uint GetFinalPathNameByHandle(Microsoft.Win32.SafeHandles.SafeFileHandle file,StringBuilder path,uint size,uint flags);
    public static void DeleteVerifiedPayload(string file,Package expected) {
        // Open without following a leaf reparse point, deny all sharing, verify and
        // delete the very same handle. A pathname replacement cannot be deleted.
        NoLinks(file);
        using(var handle=CreateFile(file,0x80010000,0,IntPtr.Zero,3,0x00200000,IntPtr.Zero)) {
            if(handle.IsInvalid)throw new IOException("Cannot exclusively open payload",new System.ComponentModel.Win32Exception());
            Info info;if(!GetFileInformationByHandle(handle,out info)||info.links!=1||(info.attr&0x410)!=0)throw new IOException("Unsafe payload handle");
            var resolved=new StringBuilder(32768);uint n=GetFinalPathNameByHandle(handle,resolved,(uint)resolved.Capacity,0);
            if(n==0||n>=resolved.Capacity||!String.Equals(resolved.ToString(),"\\\\?\\"+Path.GetFullPath(file),StringComparison.OrdinalIgnoreCase))throw new IOException("Payload path changed");
            using(var stream=new FileStream(handle,FileAccess.Read)) {
                if(stream.Length!=expected.bytes)throw new InvalidDataException("Payload size changed");
                using(var hash=SHA256.Create())if(Hex(hash.ComputeHash(stream))!=expected.sha256)throw new InvalidDataException("Payload hash changed");
                int delete=1;if(!SetFileInformationByHandle(handle,4,ref delete,4))throw new IOException("Payload retained",new System.ComponentModel.Win32Exception());
            }
        }
    }
    [StructLayout(LayoutKind.Sequential)] struct Info {
        public uint attr; public System.Runtime.InteropServices.ComTypes.FILETIME creation, access, write;
        public uint volume, sizeHigh, sizeLow, links, indexHigh, indexLow;
    }
    [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetFileInformationByHandle(Microsoft.Win32.SafeHandles.SafeFileHandle h, out Info info);
    public static string Hash(string file) { using(var s=File.OpenRead(file)) using(var h=SHA256.Create()) return Hex(h.ComputeHash(s)); }
    public static string Hex(byte[] value) { return BitConverter.ToString(value).Replace("-", "").ToLowerInvariant(); }
    public static void NoLinks(string path) {
        path=Path.GetFullPath(path);
        for(string p=path; !String.IsNullOrEmpty(p); p=Path.GetDirectoryName(p)) {
            if(!File.Exists(p) && !Directory.Exists(p)) continue;
            if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0) throw new IOException("リンク先は使用できません: "+p);
            if(File.Exists(p)) using(var f=new FileStream(p,FileMode.Open,FileAccess.Read,FileShare.Read)) {
                Info i; if(!GetFileInformationByHandle(f.SafeFileHandle,out i)||i.links!=1) throw new IOException("ハードリンクは使用できません: "+p);
            }
        }
    }
    public static string Under(string root, string relative) {
        if(String.IsNullOrEmpty(relative)||relative.IndexOf('\\')>=0||relative.StartsWith("/")) throw new InvalidDataException("Unsafe archive path");
        var parts=relative.TrimEnd('/').Split('/');
        foreach(string p in parts) {
            if(p.Length==0||p=="."||p==".."||p.EndsWith(".")||p.EndsWith(" ")||p.IndexOfAny(Path.GetInvalidFileNameChars())>=0) throw new InvalidDataException("Unsafe archive component");
            string stem=p.Split('.')[0].TrimEnd(' ').ToUpperInvariant();
            if(new[]{"CON","PRN","AUX","NUL","CLOCK$","CONIN$","CONOUT$"}.Contains(stem)||System.Text.RegularExpressions.Regex.IsMatch(stem,@"^(COM|LPT)[0-9¹²³]$")) throw new InvalidDataException("Reserved archive path");
        }
        string full=Path.GetFullPath(Path.Combine(root,String.Join(Path.DirectorySeparatorChar.ToString(),parts)));
        if(!full.StartsWith(Path.GetFullPath(root).TrimEnd('\\')+"\\",StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Outside extraction root");
        NoLinks(full); return full;
    }
    public static void Verify(string file, Package p) {
        NoLinks(file);
        if(new FileInfo(file).Length!=p.bytes||Hash(file)!=p.sha256) throw new InvalidDataException("SHA256/size mismatch: "+p.name);
        if(!String.IsNullOrEmpty(p.integrity)) {
            if(!p.integrity.StartsWith("sha512-")) throw new InvalidDataException("Unsupported integrity");
            using(var f=File.OpenRead(file)) using(var h=SHA512.Create()) if(Convert.ToBase64String(h.ComputeHash(f))!=p.integrity.Substring(7)) throw new InvalidDataException("SSRI mismatch: "+p.name);
        }
    }
    public static void CopyLimited(Stream input,Stream output,long length,CancellationToken token) {
        var buf=new byte[65536]; long n=0;
        while(n<length) { token.ThrowIfCancellationRequested(); int r=input.Read(buf,0,(int)Math.Min(buf.Length,length-n)); if(r==0) throw new InvalidDataException("Truncated archive"); output.Write(buf,0,r); n+=r; }
    }
    public static void Zip(string archive,string root,CancellationToken token) {
        NoLinks(root); Directory.CreateDirectory(root); long total=0; int count=0;
        var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using(var z=ZipFile.OpenRead(archive)) foreach(var e in z.Entries) {
            token.ThrowIfCancellationRequested(); if(++count>20000||(total+=e.Length)>1400L*1024*1024) throw new InvalidDataException("Expansion limit");
            int type=(e.ExternalAttributes>>16)&0xf000;
            if(type!=0&&type!=0x8000&&type!=0x4000) throw new InvalidDataException("Archive links/special files forbidden");
            if((e.ExternalAttributes&0x400)!=0) throw new InvalidDataException("Archive reparse point forbidden");
            string file=Under(root,e.FullName); if(!seen.Add(file)) throw new InvalidDataException("Duplicate archive path");
            if(e.FullName.EndsWith("/")) { Directory.CreateDirectory(file); continue; }
            Directory.CreateDirectory(Path.GetDirectoryName(file)); NoLinks(file);
            using(var input=e.Open()) using(var output=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None)) CopyLimited(input,output,e.Length,token);
        }
    }
    static string TarText(byte[] h,int offset,int count) { return Encoding.UTF8.GetString(h,offset,count).TrimEnd('\0'); }
    static long Octal(byte[] h,int offset,int count) { string s=Encoding.ASCII.GetString(h,offset,count).Trim('\0',' '); return s.Length==0?0:Convert.ToInt64(s,8); }
    public static void Tar(string archive,string root,CancellationToken token) {
        NoLinks(root); Directory.CreateDirectory(root); var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase); long total=0;int count=0;
        using(var f=File.OpenRead(archive)) using(var gz=new GZipStream(f,CompressionMode.Decompress)) {
            var h=new byte[512];
            while(true) {
                using(var b=new MemoryStream(h,true)) CopyLimited(gz,b,512,token);
                if(h.All(x=>x==0)) break;
                long checksum=Octal(h,148,8),actual=0; for(int i=0;i<512;i++) actual+=(i>=148&&i<156)?32:h[i];
                if(checksum!=actual) throw new InvalidDataException("TAR header checksum mismatch");
                string name=TarText(h,0,100),prefix=TarText(h,345,155);if(prefix.Length>0) name=prefix+"/"+name;
                if(!name.StartsWith("package/",StringComparison.Ordinal)) throw new InvalidDataException("Unexpected npm prefix");
                if(h[156]!=0&&h[156]!=(byte)'0'&&h[156]!=(byte)'5') throw new InvalidDataException("TAR link, extension or special entry forbidden");
                long size=Octal(h,124,12);if(size<0||++count>20000||(total+=size)>256L*1024*1024) throw new InvalidDataException("TAR expansion limit");
                string file=Under(root,name.Substring(8));if(!seen.Add(file)) throw new InvalidDataException("Duplicate TAR entry");
                if(h[156]==(byte)'5') {if(size!=0) throw new InvalidDataException("Directory has content");Directory.CreateDirectory(file);}
                else { Directory.CreateDirectory(Path.GetDirectoryName(file)); using(var output=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None)) CopyLimited(gz,output,size,token); }
                long padding=(512-size%512)%512; CopyLimited(gz,Stream.Null,padding,token);
            }
        }
    }
}

public class Installer {
    bool committedNew;
    public readonly Manifest Manifest;
    public readonly string Base, Destination;
    public bool Offline;
    public int Requests;
    public Action<string> Progress=delegate{};
    public Action<long> Bytes=delegate{};
    readonly CancellationToken token;
    public Installer(string basis,CancellationToken cancellation) {
        ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
        Base=Path.GetFullPath(basis);Destination=Path.Combine(Base,"KomaSortLocal"); token=cancellation;
        using(var s=Assembly.GetExecutingAssembly().GetManifestResourceStream("manifest.json")) using(var r=new StreamReader(s)) Manifest=new JavaScriptSerializer(){MaxJsonLength=8*1024*1024}.Deserialize<Manifest>(r.ReadToEnd());
    }
    public string RecoveryText() { return "\r\n\r\nデータ保存先: "+Path.Combine(Destination,"runtime/KomaSortData")+"\r\n削除・再導入の前に両アプリを閉じ、KomaSortData全体を別の安全な場所へコピーして退避してください。既存データを自動削除しません。新しい空フォルダーで改めて同意して導入後、アプリを閉じ、新側のKomaSortData一式も別名で退避して元の場所を空にし、退避した旧KomaSortData一式をruntimeの同名フォルダーへ置いてください。WAL/SHM等を含め異なるセットのファイルを混ぜないでください。コピー内容を確認するまで元の退避を保持してください。"; }
    public void ValidateDestination() {
        Guard.NoLinks(Base);Guard.NoLinks(Destination);
        if(File.Exists(Destination))throw new IOException("保存先が通常ファイルです。");
        string staging=Path.Combine(Base,".partial-"+new string('0',32),"runtime");
        if(Manifest.runtime.Any(e=>Path.Combine(staging,e.path).Length>=248))throw new IOException("保存先のパスが長すぎます。短いローカルパスを選んでください。");
    }
    public string ConsentSummary() {
        long bytes=Manifest.packages.Sum(p=>p.bytes);
        return "KomaSortを使う準備をします\r\n\r\n"+
            "【取得するもの・目的】\r\n・画面表示や画像処理に必要なElectron・sharpなどを取得します。\r\n・これらの依存ライブラリは配布ZIPに含まれていません。\r\n\r\n"+
            "【通信量・空き容量】\r\n・取得元は公式GitHubとnpmです。\r\n・取得する書庫は合計 約"+(bytes/1048576.0).ToString("F1")+" MiB（"+bytes.ToString("N0")+" bytes）。\r\n・通信の付帯情報や再試行分は別です。空き容量は2 GiB以上必要です。\r\n\r\n"+
            "【保存先・写真の扱い】\r\n・プログラムと依存書庫: "+Destination+"\r\n・設定と選別データ: "+Path.Combine(Destination,"runtime/KomaSortData")+"\r\n・セットアップで写真を送信したり、既存データを削除したりしません。\r\n\r\n"+
            "【ボタンを押すと】\r\n・「同意してセットアップ」: 取得→検算→保存後、本体を起動します。\r\n・「同意せず終了」: 依存を取得せず、導入・本体起動をせず終了します。\r\n・取得中は「セットアップを中断」で止められます。\r\n　確定前の未完成ファイルは残り、次回は再同意して最初から取得します。\r\n　保存の確定後なら、次回は検算して起動します。\r\n\r\n"+
            "取得先URL・版・再試行条件・ライセンスは「取得先・利用条件」タブをご確認ください。\r\nGitHubリンクを開くと、既定のブラウザーで外部サイトに接続します。";
    }
    public string ConsentText() { return ConsentSummary()+"\r\n\r\n"+ConsentDetails(); }
    public string ConsentDetails() {
        var s=new StringBuilder("取得先・利用条件\r\n候補: "+Manifest.id+"\r\n本体の許諾: ZIP直下のLICENSE.txt（MIT）。第三者原文はKomaSort-body.zip内のresources/third-partyに収録しています。導入後は本体の設定→ライセンスでも確認できます。\r\n\r\n取得合計: "+Manifest.packages.Sum(p=>p.bytes).ToString("N0")+" bytes\r\n保存先: "+Destination+"\r\n\r\n");
        foreach(var p in Manifest.packages) s.Append(p.name+" "+p.version+" / "+p.bytes.ToString("N0")+" bytes\r\n"+p.url+"\r\n\r\n");
        s.Append("合計: "+Manifest.packages.Sum(p=>p.bytes).ToString("N0")+" bytes。展開・一時領域を含め空き 2 GiB が必要です。\r\n保存先: "+Destination+"\r\n写真選別データ: "+Path.Combine(Destination,"runtime/KomaSortData")+"\r\n\r\n公式GitHubの release-assets.githubusercontent.com へのHTTPS転送のみ許容。npmは転送なし。プロキシ・ミラー不使用。ダウンロードした原文・告知・アーカイブを保存します。\r\n拒否すれば依存取得・導入・本体起動を行いません。この同意はこの版・保存先で今回の導入（各書庫最大3回の通信再試行を含む）にのみ有効です。時間切れと受信不足は最大3回、照合不一致は再試行しません。中断は未完成領域を残し、次回同意後に最初から再取得します。受信中は45秒の無進捗だけを時間切れとし、進捗が続く取得に全体の固定時間制限はありません。完成後の通常起動には取得通信を行いません。保存書庫も再検算するためdownloadsを削除すると起動は停止します。\r\n未署名のため、起動時にWindowsの警告が表示される場合があります。Windows 11 x64環境で動作確認しています。他のOS・環境は未検証です。.NET Framework 4.8以降が必要です。");
        return s.ToString();
    }
    public void Log(string message) {
        Progress(message); Guard.NoLinks(Base); string log=Path.Combine(Base,"launcher.log");Guard.NoLinks(log);
        File.AppendAllText(log,DateTime.UtcNow.ToString("o")+" "+message+Environment.NewLine,new UTF8Encoding(false));
    }
    public static bool AllowedRedirect(Uri start,Uri next) {
        return start.Host=="github.com"&&next.Scheme=="https"&&next.Port==443&&next.UserInfo.Length==0&&next.Host=="release-assets.githubusercontent.com";
    }
    async Task Download(Package p,string file) {
        if(Offline) throw new InvalidOperationException("Offline: downloader is disabled before HTTP construction");
        var start=new Uri(p.url);
        if(start.Scheme!="https"||start.Port!=443||start.UserInfo.Length>0||!(start.Host=="github.com"||start.Host=="registry.npmjs.org")) throw new InvalidDataException("Unapproved origin");
        for(int attempt=1;attempt<=3;attempt++) {
            token.ThrowIfCancellationRequested();
            try {
                using(var timeout=CancellationTokenSource.CreateLinkedTokenSource(token)) {
                    // No total body deadline: continuing progress is allowed.
                    using(var handler=new HttpClientHandler(){AllowAutoRedirect=false,UseProxy=false,AutomaticDecompression=DecompressionMethods.None})
                    using(var client=new HttpClient(handler)) {
                        client.Timeout=TimeSpan.FromSeconds(45);client.DefaultRequestHeaders.UserAgent.ParseAdd("KomaSort/1");
                        Uri current=start;
                        for(int redirect=0;redirect<=3;redirect++) {
                            token.ThrowIfCancellationRequested();Requests++;
                            Log("GET attempt="+attempt+" "+current.GetLeftPart(UriPartial.Path));
                            using(var response=await client.GetAsync(current,HttpCompletionOption.ResponseHeadersRead,timeout.Token)) {
                                int status=(int)response.StatusCode;
                                if(status>=300&&status<400) {
                                    if(response.Headers.Location==null||redirect==3) throw new InvalidDataException("Redirect limit");
                                    var next=new Uri(current,response.Headers.Location);
                                    if(!AllowedRedirect(start,next)) throw new InvalidDataException("Unapproved redirect"); current=next;continue;
                                }
                                response.EnsureSuccessStatusCode();
                                if(response.Content.Headers.ContentLength.HasValue&&response.Content.Headers.ContentLength.Value!=p.bytes) throw new InvalidDataException("Unexpected Content-Length");
                                Guard.NoLinks(file);
                                using(var input=await response.Content.ReadAsStreamAsync())
                                using(var output=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                                    await Transfer.CopyBody(input,output,p.bytes,()=>response.Dispose(),token,Bytes);
                                    output.Flush(true);
                                }
                                Guard.Verify(file,p);Log("VERIFIED "+p.name+" "+p.version+" "+p.sha256);return;
                            }
                        }
                    }
                }
                throw new InvalidDataException("No terminal download response");
            } catch(Exception ex) {
                if(File.Exists(file)) { Guard.NoLinks(file);File.Delete(file); }
                Transfer.RetryOrThrow(ex,attempt,token);
                Log("RETRY "+attempt+" "+ex.GetType().Name);
            }
            await Task.Delay(attempt*1000,token);
        }
    }
    IEnumerable<string> FilesSafe(string folder) {
        Guard.NoLinks(folder);
        foreach(string f in Directory.GetFiles(folder)) {Guard.NoLinks(f);yield return f;}
        foreach(string d in Directory.GetDirectories(folder)) {
            if(Path.GetFullPath(d)==Path.Combine(Destination,"runtime/KomaSortData").Replace('/','\\')) {Guard.NoLinks(d);continue;}
            foreach(string f in FilesSafe(d))yield return f;
        }
    }
    public void VerifyRuntime(string runtime) {
        Guard.NoLinks(runtime);var expected=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach(var entry in Manifest.runtime) {
            token.ThrowIfCancellationRequested();string p=Guard.Under(runtime,entry.path);expected.Add(p);
            if(!File.Exists(p)||new FileInfo(p).Length!=entry.bytes||Guard.Hash(p)!=entry.sha256) throw new InvalidDataException("Runtime verification failed: "+entry.path);
        }
        foreach(string p in FilesSafe(runtime)) if(!expected.Contains(p)) throw new InvalidDataException("Unexpected runtime file: "+p);
    }
    public Task Prepare() { return PrepareCore(null); }
    public sealed class Consent { internal Installer owner; internal string text; internal bool used; }
    public Consent AcceptConsent() { return new Consent { owner=this, text=ConsentText() }; }
    public Task PrepareNew(Consent consent) { if(consent==null)throw new InvalidOperationException("明示同意が必要です。");return PrepareCore(consent); }
    async Task PrepareCore(Consent consent) {
        bool install=consent!=null;
        if(install) { if(consent.owner!=this||consent.used||consent.text!=ConsentText())throw new InvalidOperationException("同意はこの版・保存先・試行にのみ有効です。");consent.used=true;token.ThrowIfCancellationRequested(); }
        Guard.NoLinks(Base);Guard.NoLinks(Destination);
        if(!install) {
            if(File.Exists(Destination))throw new IOException("保存先がフォルダーではなく通常ファイルです。別の空フォルダーを選んでください。");
            if(Offline&&!Directory.Exists(Destination))throw new InvalidOperationException("初回はofflineでは導入できません。閉じて通常起動し、取得内容に同意してください。");
            if(!Directory.Exists(Destination))throw new InvalidDataException("既存ランタイムが欠落しました。取得は開始しません。閉じて再実行し、表示内容に改めて同意してください。");
            Guard.NoLinks(Path.Combine(Destination,"COMPLETE"));
            if(!File.Exists(Path.Combine(Destination,"COMPLETE"))||File.ReadAllText(Path.Combine(Destination,"COMPLETE"))!=Manifest.id) throw new InvalidDataException("Incomplete/unrecognized destination. Preserve it and use a new empty prototype folder.");
            VerifyRuntime(Path.Combine(Destination,"runtime"));
            foreach(var p in Manifest.packages)Guard.Verify(Guard.Under(Destination,"downloads/"+p.file),p);
            Log("READY existing; download requests="+Requests);return;
        }
        if(Directory.Exists(Destination)||File.Exists(Destination))throw new IOException("既存の保存先は上書きしません。");
        ValidateDestination();
        if(Offline)throw new InvalidOperationException("Offline mode cannot install missing dependencies");
        Guard.Verify(Guard.Under(Base,Manifest.payload.file),Manifest.payload);
        if(new DriveInfo(Path.GetPathRoot(Base)).AvailableFreeSpace<2L*1024*1024*1024)throw new IOException("At least 2 GiB free space required");
        string stage=Path.Combine(Base,".partial-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(stage);
        string downloads=Path.Combine(stage,"downloads"),runtime=Path.Combine(stage,"runtime");Directory.CreateDirectory(downloads);Directory.CreateDirectory(runtime);
        Log("BEGIN staging="+Path.GetFileName(stage));
        foreach(var p in Manifest.packages) { await Download(p,Path.Combine(downloads,p.file)); }
        foreach(var p in Manifest.packages)Guard.Verify(Path.Combine(downloads,p.file),p);
        Log("EXTRACT verified archives; npm scripts never executed");
        Guard.Zip(Path.Combine(downloads,Manifest.packages[0].file),runtime,token);
        File.Move(Path.Combine(runtime,"electron.exe"),Path.Combine(runtime,"KomaSort.exe"));
        File.Delete(Path.Combine(runtime,"resources/default_app.asar"));
        Guard.Zip(Path.Combine(Base,Manifest.payload.file),runtime,token);
        foreach(var p in Manifest.packages.Skip(1))Guard.Tar(Path.Combine(downloads,p.file),Guard.Under(runtime,"resources/app/node_modules/"+p.name),token);
        VerifyRuntime(runtime);token.ThrowIfCancellationRequested();
        File.WriteAllText(Path.Combine(stage,"COMPLETE"),Manifest.id,new UTF8Encoding(false));
        Guard.NoLinks(stage);Guard.NoLinks(Destination);Directory.Move(stage,Destination);
        Log("READY committed; download requests="+Requests);
        committedNew=true;
    }
    public async Task CleanupPayloadAfterLaunch(Process process) {
        if(!committedNew)return;
        try {
            // A successful Process.Start alone is not an initialized application.
            bool ready=false;
            for(int n=0;n<100;n++) {
                token.ThrowIfCancellationRequested();process.Refresh();
                if(process.HasExited)break;
                if(process.MainWindowHandle!=IntPtr.Zero&&process.MainWindowTitle=="KomaSort"){ready=true;break;}
                await Task.Delay(200,token);
            }
            if(!ready)throw new IOException("Application window not confirmed");
            token.ThrowIfCancellationRequested();
            if(Manifest.payload.file!="KomaSort-body.zip")throw new IOException("Unexpected payload name");
            Guard.DeleteVerifiedPayload(Guard.Under(Base,"KomaSort-body.zip"),Manifest.payload);
            Log("CLEANUP deleted verified KomaSort-body.zip; runtime/downloads retained");
        } catch(Exception ex) {
            // Cleanup is optional; never invalidate the verified installation.
            try { Log("CLEANUP retained KomaSort-body.zip: "+ex.GetType().Name+" "+ex.Message); } catch { }
        }
    }
    public Process Launch() {
        string runtime=Path.Combine(Destination,"runtime");
        var info=new ProcessStartInfo(Path.Combine(runtime,"KomaSort.exe")){UseShellExecute=false,WorkingDirectory=runtime};
        foreach(string key in info.EnvironmentVariables.Keys.Cast<string>().ToArray())
            if(key.StartsWith("ELECTRON_",StringComparison.OrdinalIgnoreCase)||key.StartsWith("NODE_",StringComparison.OrdinalIgnoreCase)) info.EnvironmentVariables.Remove(key);
        info.EnvironmentVariables.Remove("KOMASORT_TEST");
        Log("LAUNCH verified KomaSort; requests="+Requests);return Process.Start(info);
    }
}

public class LauncherForm:Form {
    readonly TextBox detail=new TextBox(){Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Vertical,Dock=DockStyle.Fill};
    readonly Button accept=new Button(){Text="同意してセットアップ(&A)",AutoSize=true,AccessibleName="同意してセットアップ"};
    readonly Button reject=new Button(){Text="同意せず終了(&N)",AutoSize=true,AccessibleName="同意せず終了"};
    readonly Button cancel=new Button(){Text="セットアップを中断(&C)",AutoSize=true,Enabled=false,AccessibleName="セットアップを中断"};
    readonly Label state=new Label(){AutoSize=true,Text="初回取得には同意が必要です。"};
    readonly Installer installer; readonly CancellationTokenSource cts=new CancellationTokenSource(); bool running;
    public LauncherForm(string basis,bool offline) {
        AutoScaleMode=AutoScaleMode.Dpi;ClientSize=new System.Drawing.Size(860,680);MinimumSize=new System.Drawing.Size(640,480);StartPosition=FormStartPosition.CenterScreen;
        Font=new System.Drawing.Font("Yu Gothic UI",10);
        installer=new Installer(basis,cts.Token){Offline=offline};
        bool existing=Directory.Exists(installer.Destination)||File.Exists(installer.Destination)||offline;
        Text=existing?"KomaSortを読み込み中…":"KomaSort 初回セットアップ";
        detail.Text=existing?"KomaSortを読み込み中…\r\n保存済みのプログラムと依存書庫を検証しています。\r\n保存先: "+installer.Destination:installer.ConsentSummary();
        state.Text=existing?"KomaSortを読み込み中…":"初回取得には同意が必要です。";
        accept.Visible=reject.Visible=!existing;
        detail.AccessibleName="セットアップの説明";detail.TabIndex=0;
        var tabs=new TabControl(){Dock=DockStyle.Fill,AccessibleName="セットアップ情報"};
        var summary=new TabPage(existing?"読み込み状況":"セットアップの概要");summary.Controls.Add(detail);tabs.TabPages.Add(summary);
        if(!existing) {
            var terms=new TabPage("取得先・利用条件");
            terms.Controls.Add(new TextBox(){Multiline=true,ReadOnly=true,WordWrap=true,ScrollBars=ScrollBars.Vertical,Dock=DockStyle.Fill,Text=installer.ConsentDetails(),AccessibleName="取得先とライセンスの詳細"});
            tabs.TabPages.Add(terms);
        }
        var project=new LinkLabel(){Text="KomaSortのGitHubを開く",AutoSize=true,AccessibleName="KomaSortのGitHubを開く",Margin=new Padding(4,8,4,8)};
        project.LinkClicked+=delegate {try {Process.Start(new ProcessStartInfo("https://github.com/Kakeru347/KomaSort"){UseShellExecute=true});}catch {MessageBox.Show(this,"ブラウザーを開けませんでした。https://github.com/Kakeru347/KomaSort をブラウザーへ入力してください。","KomaSort");}};
        var buttons=new FlowLayoutPanel(){Dock=DockStyle.Fill,AutoSize=true,WrapContents=true,Padding=new Padding(4)};
        buttons.Controls.AddRange(new Control[]{accept,reject,cancel,project});
        state.Dock=DockStyle.Fill;state.Padding=new Padding(8);state.AutoSize=true;
        var layout=new TableLayoutPanel(){Dock=DockStyle.Fill,ColumnCount=1,RowCount=3};
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent,100));layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.Controls.Add(tabs,0,0);layout.Controls.Add(state,0,1);layout.Controls.Add(buttons,0,2);Controls.Add(layout);
        Resize+=delegate {state.MaximumSize=new System.Drawing.Size(Math.Max(200,ClientSize.Width-24),0);};
        CancelButton=reject;
        Shown+=delegate {var area=Screen.FromControl(this).WorkingArea;if(Width>area.Width||Height>area.Height){Size=new System.Drawing.Size(Math.Min(Width,area.Width),Math.Min(Height,area.Height));Location=area.Location;}};
        reject.Click+=delegate{Close();};cancel.Click+=delegate{cts.Cancel();state.Text="中断処理中です…";};
        accept.Click+=async delegate { await Run(true); };
        FormClosing+=delegate(object sender,FormClosingEventArgs e){if(running){cts.Cancel();e.Cancel=true;}};
        Shown+=async delegate {detail.SelectionStart=0;detail.SelectionLength=0;ActiveControl=existing?cancel:reject;if(existing) await Run(false);};
    }
    async Task Run(bool consent) {
        running=true;accept.Enabled=reject.Enabled=false;cancel.Enabled=true;
        bool completedDisplay=false;
        var progress=new Progress<string>(s=>{if(!IsDisposed&&running&&!completedDisplay)state.Text=consent?(s.Length>100?s.Substring(0,100):s):"KomaSortを読み込み中…";});
        installer.Progress=s=>((IProgress<string>)progress).Report(s);
        try {
            if(consent)installer.Log("CONSENT accepted; "+installer.ConsentText().Replace("\r\n"," | "));
            var consentForAttempt=consent?installer.AcceptConsent():null;
            await Task.Run(async ()=> {if(consent)await installer.PrepareNew(consentForAttempt);else await installer.Prepare();});
            cts.Token.ThrowIfCancellationRequested();
            if(consent) {
                completedDisplay=true;
                installer.Progress=delegate{};
                detail.Text="セットアップが完了しました。\r\n取得・検算・保存が正常に完了しました。\r\nまもなくKomaSortを起動します。";
                state.Text="セットアップが完了しました。まもなく起動します…";
                // Paint the committed result before starting the readable interval.
                detail.Refresh();state.Refresh();
                await Task.Delay(3000,cts.Token);
            }
            cts.Token.ThrowIfCancellationRequested();
            using(var process=installer.Launch()) {if(consent)await installer.CleanupPayloadAfterLaunch(process);}
            running=false;Close();
        } catch(OperationCanceledException) {state.Text="中断しました。本体は起動しません。確定済みなら次回は検証して起動、未完成なら再同意して取得します。";}
        catch(TimeoutException ex) {state.Text="時間切れ: "+ex.Message;MessageBox.Show(this,ex.Message+installer.RecoveryText(),"KomaSort — 時間切れ");}
        catch(Exception ex) {state.Text="停止: "+ex.Message;MessageBox.Show(this,ex.Message+installer.RecoveryText(),"KomaSort — 起動しません",MessageBoxButtons.OK,MessageBoxIcon.Error);}
        finally {running=false;cancel.Enabled=false;reject.Text="閉じる";reject.Visible=true;reject.Enabled=true;}
    }
}

public static class Program {
    [STAThread] public static int Main(string[] args) {
        if(!Environment.Is64BitOperatingSystem)return 2;
        ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
        Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        string basis=Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory);
        try {
            Guard.NoLinks(basis);
            string lockPath=Path.Combine(basis,"launcher.lock");Guard.NoLinks(lockPath);
            using(var gate=new FileStream(lockPath,FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None)) {
                if(args.Any(a=>a!="--offline"))throw new ArgumentException("Supported option: --offline");
                Application.Run(new LauncherForm(basis,args.Contains("--offline")));
            }
            return 0;
        } catch(Exception ex) {MessageBox.Show(ex.Message,"KomaSort — 起動できません",MessageBoxButtons.OK,MessageBoxIcon.Error);return 1;}
    }
}
