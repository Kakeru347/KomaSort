# KomaSort 画面素材の出典

操作・状態表示はMicrosoft Fluent UI System Icons、公式npm @fluentui/svg-icons 1.1.348（MIT）。20px Regular/Filledの必要な35図柄（70ファイル）のみをsrc/icons.tsxへインライン化。パスを保持しReact属性名、currentColor、サイズ、装飾用aria-hiddenを適用。通常Regular、選択したボタンと評価済み星はFilled。外部通信・アイコンフォントは使いません。

導入元 https://github.com/microsoft/fluentui-system-icons 、npmの取得先とintegrityはpackage-lock.jsonに固定。ファイル対応とSHA256はFLUENT-ICONS.json。MIT原文はFluentUI-System-Icons-LICENSE.txt、上流NOTICEはFluentUI-System-Icons-NOTICE.txt。両原文は公式タグ1.1.348から取得し無改変で同梱。

EXE・ウィンドウ・アプリ内のロゴは生成画像「フィルムのK」です。ビルド入力はassets/komasort-film-k-public.png（SHA256 04f25b8fc43e13a6c764e30505af6636fe8962a42387125c1d897160a919eb73）。生成画像の原本（SHA256 6ddb990bac1fe9184e881ddf713fd9afec1bc18f26fbd65d73ec0ba4460d009b）から来歴・テキストチャンクを除いた派生画像で、画素は同一です。アプリには256px PNGと16/24/32/48/64/128/256px ICOを生成して使用します。Electron既定ロゴは製品ロゴとして使用しません。

使い方の6画像はWindows 11上で合成データを用いて撮影した操作画面です。可逆WebPで収録し、個人写真や実利用者のパスは含みません。

通常文字はOS側のSegoe UI/Yu Gothic UI/sans-serif、原文表示はConsolas/Yu Gothic UI/monospace、グラフはsans-serifを指定。フォントファイルを同梱しません。Windows標準ダイアログはOS/Electron側の素材で、個別素材として抽出・再配布しません。

WindowsフォントFAQ https://learn.microsoft.com/en-us/typography/fonts/font-faq 。素材の商標・許諾の全面保証ではありません。各原文と実行環境の条件を参照してください。

| 画面側の対応名 | 公式SVGファイル |
|---|---|
| FolderOpen | folder_open_20_regular.svg |
| FolderOpen | folder_open_20_filled.svg |
| Settings2 | settings_20_regular.svg |
| Settings2 | settings_20_filled.svg |
| LayoutGrid | grid_20_regular.svg |
| LayoutGrid | grid_20_filled.svg |
| Image | image_20_regular.svg |
| Image | image_20_filled.svg |
| Columns2 | layout_column_two_20_regular.svg |
| Columns2 | layout_column_two_20_filled.svg |
| ChartNoAxesColumn | data_bar_vertical_20_regular.svg |
| ChartNoAxesColumn | data_bar_vertical_20_filled.svg |
| Upload | arrow_upload_20_regular.svg |
| Upload | arrow_upload_20_filled.svg |
| Undo2 | arrow_undo_20_regular.svg |
| Undo2 | arrow_undo_20_filled.svg |
| RefreshCw | arrow_sync_20_regular.svg |
| RefreshCw | arrow_sync_20_filled.svg |
| PanelLeft | panel_left_20_regular.svg |
| PanelLeft | panel_left_20_filled.svg |
| PanelRight | panel_right_20_regular.svg |
| PanelRight | panel_right_20_filled.svg |
| Search | search_20_regular.svg |
| Search | search_20_filled.svg |
| Scan | scan_20_regular.svg |
| Scan | scan_20_filled.svg |
| ChevronLeft | chevron_left_20_regular.svg |
| ChevronLeft | chevron_left_20_filled.svg |
| ChevronRight | chevron_right_20_regular.svg |
| ChevronRight | chevron_right_20_filled.svg |
| Focus | target_20_regular.svg |
| Focus | target_20_filled.svg |
| Link2 | link_20_regular.svg |
| Link2 | link_20_filled.svg |
| Star | star_20_regular.svg |
| Star | star_20_filled.svg |
| X | dismiss_20_regular.svg |
| X | dismiss_20_filled.svg |
| Check | checkmark_20_regular.svg |
| Check | checkmark_20_filled.svg |
| Clock | clock_20_regular.svg |
| Clock | clock_20_filled.svg |
| Minus | subtract_20_regular.svg |
| Minus | subtract_20_filled.svg |
| Circle | circle_20_regular.svg |
| Circle | circle_20_filled.svg |
| ZoomIn | zoom_in_20_regular.svg |
| ZoomIn | zoom_in_20_filled.svg |
| ZoomOut | zoom_out_20_regular.svg |
| ZoomOut | zoom_out_20_filled.svg |
| Plus | add_20_regular.svg |
| Plus | add_20_filled.svg |
| HardDrive | hard_drive_20_regular.svg |
| HardDrive | hard_drive_20_filled.svg |
| Pencil | edit_20_regular.svg |
| Pencil | edit_20_filled.svg |
| FolderInput | folder_arrow_right_20_regular.svg |
| FolderInput | folder_arrow_right_20_filled.svg |
| Images | image_multiple_20_regular.svg |
| Images | image_multiple_20_filled.svg |
| ExternalLink | open_20_regular.svg |
| ExternalLink | open_20_filled.svg |
| Copy | copy_20_regular.svg |
| Copy | copy_20_filled.svg |
| Trash2 | delete_20_regular.svg |
| Trash2 | delete_20_filled.svg |
| ImageOff | image_off_20_regular.svg |
| ImageOff | image_off_20_filled.svg |
| LoaderCircle | spinner_ios_20_regular.svg |
| LoaderCircle | spinner_ios_20_filled.svg |
