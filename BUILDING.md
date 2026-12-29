# KomaSortのビルド

製品バージョン1.0.0、配布識別子candidate9のWindows用ZIPを生成する手順です。配布済みのアプリと対応ソースは[Releases](https://github.com/Kakeru347/KomaSort/releases)から入手できます。

## 必要な環境

- Windows 11 x64、PowerShell、Windowsのtar。
- Python 3.10以降。
- Node.js 24系を目安に、[package-lock.json](app/package-lock.json)で固定した依存の要件を満たすNode.jsとnpm。
- 既設.NET Framework 4.8の64ビットC#コンパイラー。SystemRoot配下の`Microsoft.NET/Framework64/v4.0.30319/csc.exe`を使用します。
- 開発依存と、UI試験用のElectron 45.8.2 Windows x64実行配布物。

ソースツリーにnode_modulesや取得対象ネイティブ依存は含みません。利用者向けランチャーの初回取得と開発環境の依存準備は別です。

## 依存準備と試験

ソースルートから実行します。

```powershell
Set-Location app
npm ci
npx --no-install install-electron
npm run check
npm test
npm run e2e
Set-Location ..
```

`npm ci`には通常npmレジストリへの接続が必要です。固定Electronパッケージには実行配布物を自動取得するpostinstallがないため、npm ciだけではUI試験用実行物が揃いません。install-electronが固定版とOS/CPUに対応する公式配布物を取得・検算します。通常は公式GitHub Releasesと転送先への接続が必要です。`--no-install`はnpxによるCLI追加取得を防ぐ指定で、このコマンド自身のダウンロードは止めません。

npmとElectronのキャッシュは別です。既設依存や別フォルダーのdist/path.txtを使った検証は、新規取得環境の検証とは区別してください。取得失敗時は終了コードとログを確認し、成功扱いにしません。試験は合成データをOS一時フォルダーまたはGit管理外の.localに作ります。実写真や実カタログを入力しないでください。

## 初回公式取得版の生成

ソースルートにbuild-outputが存在しないことを確認して実行します。既存の出力を上書きしません。

```powershell
python build-release.py
```

build-outputに本体ZIP、依存台帳、ランチャーと`KomaSort-1.0.0-candidate9-Windows-x64.zip`及びSHA256が生成されます。固定入力は[launcher/manifest.json](launcher/manifest.json)、payload-template、distribution-inputsです。app/distはソースから生成されます。

ガイドを変更した場合はappで`npm run build -- --pack`を実行し、生成したpackaged/使い方.txtとpayload-template/使い方.txtを照合・更新してから再生成します。直接取得版は上記のbuild-release.pyで生成します。

## 文字コードと再現性

文書はUTF-8を使用します。ガイド生成物はBOM付きUTF-8/CRLFです。第三者原文・NOTICE・画像・固定入力は元のバイトを保持してください。.gitattributesは固定入力の自動改行変換を抑止します。

SOURCE-FILES.jsonはソース入力のサイズとSHA256を記録します。変更後は台帳と生成物を再照合してください。Node/npm・lockfile・OS/CPU・Electronを揃えて生成物を比較します。EXEのコンパイル時刻等により、ZIP全体が完全に同じバイトになるとは限りません。

本ソースはKomaSort本体とランチャーのビルド入力です。上流ネイティブライブラリ全ての対応ソースを含む書庫ではありません。第三者の条件は[第三者ソフトウェアの案内](app/third-party/README.md)を参照してください。

## お問い合わせ

ビルドや対応ソースに関するお問い合わせは[GitHub Issues](https://github.com/Kakeru347/KomaSort/issues)へお寄せください。
