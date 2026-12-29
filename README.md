# KomaSort

KomaSort（コマソート）は、写真の取り込み・選別・比較・撮影分析を行うWindows向けアプリです。元写真を変更せず、評価や設定を専用のデータフォルダーに保存します。

## ダウンロードと導入

[Releases](https://github.com/Kakeru347/KomaSort/releases)からWindows用ZIPと対応するSHA256ファイルをダウンロードしてください。現在の版は **1.0.0-candidate9（検証版）** です。

1. ZIPを個人用の空フォルダーへ全展開します。
2. `KomaSort-Launcher.exe`を開き、取得先・容量・保存先・利用条件を確認します。
3. 同意すると必要な依存を公式GitHub・npmから取得し、検算・保存後に本体を起動します。

初回に取得する書庫は約160.3 MiBです。通信の付帯情報や再試行分は別に発生します。Electron・sharp等の取得対象ネイティブバイナリは同梱していません。正常な2回目以降の起動では、保存済みファイルを検算し、追加取得は行いません。

Windows 11 x64、既存の.NET Framework 4.8以降、2 GiB以上の空き容量が必要です。Node.jsやSDKの導入、管理者権限は不要です。同期フォルダー・ネットワーク共有・リンク経由への配置は対象外です。

本アプリは未署名のため、起動時にWindowsの警告が表示される場合があります。動作確認はWindows 11 x64・NTFS環境で行っています。他のOS・環境、実exFAT/FAT32、完全に通信を遮断した環境での全機能は未検証です。

## 使い方と更新

- [初回起動・更新・バックアップ・復旧](distribution-inputs/README.md)
- [写真の選別と対応形式](app/README.md)
- [使い方](app/src/guide.txt)
- [ソースからのビルド](BUILDING.md)

更新前にアプリを終了し、KomaSortData全体をWAL/SHMも含めて別の場所へ退避してください。新版は別の空フォルダーへ全展開します。元写真と出力ファイルも別途保全し、確認が済むまで旧版・元ZIP・退避データを残してください。詳しくは上の更新・復旧手順を参照してください。

## ソースとライセンス

`app`は本体と試験、`launcher`は初回取得ランチャー、`payload-template`と`distribution-inputs`は配布用の固定入力です。SOURCE-FILES.jsonにソース入力のサイズとSHA256を記録しています。

作成者: LaboxWorks。本体は[MIT License](app/LICENSE.txt)です。[第三者ソフトウェアの原文・告知](app/third-party/README.md)と[素材の出典](app/third-party/ASSETS.md)も参照してください。README.ijgを含む上流原文を保持しています。

取得済みruntimeとdownloadsは配布対象外です。別途再配布する場合は各上流の許諾条件に従ってください。本アプリのソースZIPは、取得する全ネイティブ依存の対応ソースをまとめたものではありません。

## お問い合わせ

不具合・使い方・ライセンス・第三者告知・対応ソースに関するお問い合わせは、[GitHub Issues](https://github.com/Kakeru347/KomaSort/issues)へお寄せください。対象の版、配布ファイル名、該当する機能や第三者ソフトウェア名を添えてください。写真・カタログ・個人情報・秘密値は投稿しないでください。
