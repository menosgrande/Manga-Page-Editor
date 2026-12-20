# プロジェクト保存形式（Project JSON）

外部からプロジェクトを組み立てる場合の正本。検証・修復の実装は
`src/core/project.ts` の `normalizeProjectWithReport` で、本書と食い違う場合は
実装が正しい。

## Version 3（現行）

```jsonc
{
  "version": 3,
  "pages": [ /* PageData、1件以上 */ ],
  "assets": [ /* ImageAsset */ ]
}
```

### PageData

```jsonc
{
  "id": "page-1",                 // 全要素で一意な文字列ID（重複はエラー）
  "page": {
    "width": 800,                 // 50〜10000
    "height": 1131,               // 50〜10000
    "background": "#ffffff",      // #rgb / #rrggbb / "transparent"
    "panelBorder": {              // 省略可（既定：黒・表示・幅5・溝0）
      "color": "#111111", "visible": true,
      "width": 5, "outerWidth": 5, "gutter": 0, "fill": "none"
    },
    "panelArea": { "x": 24, "y": 140, "width": 752, "height": 967 }, // 省略可。コマ割り領域（タイトル帯など）
    "print": { "bleed": 12, "safe": 26 },  // 省略可。塗り足し・安全領域
    "pageNumber": true            // 省略可。ノンブル表示
  },
  "panels": [ /* Panel、1件以上 */ ],
  "images": [ /* ImageItem */ ],
  "bubbles": [ /* Bubble */ ],
  "effects": [ /* EffectItem、省略可 */ ],
  "topology": { /* 省略可。共有境界トポロジー。無ければpanelsから再構築 */ }
}
```

### Panel

```jsonc
{
  "id": "panel-1",
  "points": [{ "x": 0, "y": 0 }, { "x": 800, "y": 0 },
             { "x": 800, "y": 565 }, { "x": 0, "y": 565 }], // 3点以上
  "strokeWidth": 5,
  "fill": "none",        // 省略可。"none" | "tone" | "tone-light" | "tone-dark" | 色
  "borderColor": "#111111", "borderWidth": 5,   // 省略可
  "borderStyle": "solid",  // 省略可。solid | dashed | double | rounded
  "borderVisible": true    // 省略可
}
```

### ImageAsset / ImageItem

画像の実データは `assets` に一度だけ格納し、配置は `assetId` で参照する。

```jsonc
// assets[]
{ "id": "asset-1", "src": "data:image/png;base64,…", "name": "a.png",
  "width": 1024, "height": 1024, "hasAlpha": false, "library": true }

// images[]
{ "id": "image-1", "assetId": "asset-1", "name": "a.png",
  "x": 0, "y": 0, "width": 800, "height": 565, "rotation": 0,
  "panelId": "panel-1",   // nullでコマ外（マスクなし）
  "opacity": 1,
  "coverMode": true, "backgroundFixed": true,  // 省略可
  "keepAspectRatio": true, "flipX": false,     // 省略可
  "grayscale": false, "contrast": 1 }          // 省略可
```

- 配置から参照されないアセットは素材ライブラリ扱い（`library: true`）として保持される。
- `assetId` の参照先が無い配置は、`src`（data URL）があればアセット化され、
  無ければエラーになる。
- 全要素共通の省略可フィールド：`zIndex`、`hidden`、`locked`、`groupId`。

### Bubble

必須は `id, x, y, width, height, tailX, tailY, text, fontSize, kind, vertical`。
他は省略可で、未設定時は既定値で描画される。

```jsonc
{ "id": "bubble-1", "x": 480, "y": 60, "width": 180, "height": 240,
  "tailX": 560, "tailY": 340,          // トゲ先端
  "text": "セリフ",                     // ルビは ｜漢字《かんじ》 形式
  "fontSize": 24,                       // 8〜96に丸められる
  "kind": "oval",                       // oval | shout | rounded | rect | cloud | hex | tag
  "vertical": true,
  "panelId": "panel-1",                 // 省略可。存在しないIDはnullに修復
  "fontFamily": null,                   // 省略可。同梱書体の値のみ有効
  "lineSpacing": 1.25, "letterSpacing": 0,
  "tailLength": 13, "tailWidth": 12, "tailCurve": 0.25,
  "tailHidden": false, "thoughtTail": false, "doubleFrame": false,
  "fill": "#ffffff", "fillOpacity": 0.9,
  "strokeColor": "#17191d", "strokeWidth": 2,
  "strokeStyle": "dotted",              // dotted=ささやき / wavy=震え声
  "bluntness": 0.5,                     // アール（丸み）
  "wobble": 0.9, "wobbleSeed": 1.2,
  "cloudBumps": 9, "shoutSpikes": 16 }
```

範囲外の数値はエラーではなく範囲内に丸められ、修復として報告される。
未知の `kind` は `oval` に修復される。`tailLength` 未設定の旧データには
短い既定値（13）が補われる。

### EffectItem

```jsonc
{ "id": "effect-1", "kind": "concentration",  // concentration=集中線 | speed=流線
  "x": 0, "y": 0, "width": 800, "height": 565,
  "panelId": "panel-1", "color": "#111111", "opacity": 0.28,
  "density": 40, "innerRadius": 0.3, "angle": 0, "lineWidth": 2, "seed": 1 }
```

## 検証と修復の方針

- 構造的破損（必須データ欠落、ID重複、非有限の座標、トポロジー不整合）は
  具体的なメッセージ付きで拒否される。
- 安全に直せる問題（参照先のない `panelId`、範囲外の値、未知の形状）は
  修復され、読み込み時に修復内容が通知される。

## 旧バージョン

- v2：単一ページ形式（`page` / `panels` / `images` / `bubbles` / `topology` / `assets`）。
- v1：`images[].src` に実データを持つ形式。読み込み時にアセットへ変換される。
- どちらも読み込み後はv3として保存される。

## 自動保存と出力

- 自動保存はIndexedDB内の名前付きスロット＋履歴（最大10件）に保存され、
  JSONファイルには含まれない。外部投入は既定で `external` スロットに入り、
  メインの自動保存を上書きしない。詳細は [EXTERNAL_API.md](EXTERNAL_API.md)。
- PNG出力は1x〜4x。出力倍率はプロジェクトデータに含まれない。
- フォントファイルはプロジェクトに埋め込まれない。

保存形式を変更する場合は、旧バージョンの読み込み互換性を維持する移行関数とテストを追加する。
