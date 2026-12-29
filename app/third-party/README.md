# 第三者ソフトウェアのライセンス

KomaSort本体はMIT License（© 2026 LaboxWorks）です。第三者ソフトウェアには各許諾条件と著作権表示が適用されます。本体のMIT Licenseで置き換えたり、第三者の権利を制限したりするものではありません。

配布ZIPはElectron・sharp等の取得対象ネイティブバイナリを含みません。利用者の明示的同意後に公式配布元から取得します。版・URL・サイズ・SHA256・SSRIはDEPENDENCIES.json、同梱と取得の区別はBUNDLED-DEPENDENCIES.jsonに記録しています。

取得後の原文・NOTICEは保持してください。runtimeとdownloadsは配布対象外です。別途配布する場合は、原文・著作権表示・変更告知の保持、対応ソースの提供、差し替え・再リンク等、それぞれの許諾条件に従ってください。取得物に関する必要な対応ソースの提供が、本アプリのソースZIPだけで全て満たされるものではありません。

## 原文と部品一覧

本体の設定にあるライセンス一覧で原文を閲覧できます。取得後のresources/third-party/PACKAGES.jsonに掲載名・版・許諾と原文の対応を記録します。ElectronとChromiumの原文は取得後のruntimeにも保存されます。原文の収録と対応するネイティブバイナリの同梱は別です。

sharp Windows x64はApache-2.0 AND LGPL-3.0-or-laterを表記しています。Apache、LGPL 3、GPL 3、libvipsと各ライブラリの原文・告知を参照してください。

## 上流の資料

- [Electron 45.8.2](https://github.com/electron/electron/tree/v45.8.2)
- [sharp 0.35.6](https://github.com/lovell/sharp/tree/v0.35.6)
- [sharp-libvips 1.3.5](https://github.com/lovell/sharp-libvips/tree/v1.3.5)
- [libvips 8.18.8](https://github.com/libvips/libvips/tree/v8.18.8)
- [Windows用上流ビルド](https://github.com/libvips/build-win64-mxe/tree/v8.18.8)

## cairoの上流変更情報

cairo 1.18.6に関し、build-win64-mxe 8.18.8の上流パッチに記載された変更情報です。日付・変更者は上流の記録で、KomaSort独自の変更日や取得DLLのビルド日を示すものではありません。

| 上流変更日 | 変更内容 | 上流変更者 | 変更ファイル |
|---|---|---|---|
| 2019-11-25 | -D_FORTIFY_SOURCE=2フラグを除去 | Kleis Auke Wolthuizen | meson.build |
| 2020-03-20 | MinGWでプラットフォーム固有関数のマッピングを回避 | Kleis Auke Wolthuizen | src/cairo-compiler-private.h |
| 2023-09-25 | .pcファイルで-DCAIRO_WIN32_STATIC_BUILDを公開 | Kleis Auke Wolthuizen | src/meson.build |
| 2025-04-28 | 特定条件のDWriteグリフビットマップ取得にD2Dを使用 | Luca Bacci | src/win32/cairo-dwrite-font.cpp |
| 2026-09-22 | DWrite無効時のWin32ビルドを修正 | Luca Bacci | src/win32/cairo-win32-system.c |
| 2022-03-20 | Win32のサーフェスとフォントのバックエンドを無効化 | Kleis Auke Wolthuizen | meson.build |


これらの記録だけで取得バイナリの全変更や許諾適合を確定するものではありません。cairo・selectors等のネイティブ依存を別途配布する場合は、該当版の原文・変更告知・対応ソースと提供条件を確認してください。

## README.ijgへの参照

[mozjpegのLICENSE原文](mozjpeg-0826579-LICENSE.md)と、同じ上流コミットの[README.ijg原文](README.ijg)を変更せず収録しています。出典とSHA256はSOURCES.jsonに記載しています。ネイティブ依存を別途再配布する場合は、対応する版と利用範囲に適用される条件を確認してください。

This software is based in part on the work of the Independent JPEG Group.
