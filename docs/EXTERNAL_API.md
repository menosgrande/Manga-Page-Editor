# 外部インターフェース（postMessage）

ホストページ（iframeでMPEを埋め込む側、または同一ウィンドウの別スクリプト）から、
UI操作なしでプロジェクト投入・取得・PNG出力を呼ぶための契約。

## 送受信形式

リクエスト（ホスト → MPE）：

```js
iframe.contentWindow.postMessage(
  { type: 'mpe:request', id: 'req-1', method: 'ping', params: {} },
  'https://menosgrande.github.io',
);
```

- `id`：文字列または数値。応答にそのまま返るので、複数リクエストの対応付けに使う。
- `method`：`ping` / `loadProject` / `getProject` / `exportPng` / `assemblePage`
- `params`：省略可（既定 `{}`）

応答（MPE → ホスト、リクエスト送信元へ `event.origin` 宛て）：

```js
{ type: 'mpe:response', id: 'req-1', ok: true, result: { /* method別 */ } }
{ type: 'mpe:response', id: 'req-1', ok: false, error: { code: 'invalid_request', message: '…' } }
```

`type: 'mpe:request'` でないメッセージは無視され、応答も返らない。

エラーコード：

| code | 意味 |
|---|---|
| `invalid_request` | id欠落、params不正、プロジェクト検証失敗など |
| `unknown_method` | 未対応のmethod |
| `export_failed` | PNG生成失敗（理由はmessage） |
| `not_ready` | エディタ初期化前 |
| `forbidden_origin` | 許可されていないoriginからの非ping呼び出し |

## メソッド

### ping

疎通確認。結果：`{ version: 1, methods: ['ping', 'loadProject', 'getProject', 'exportPng', 'assemblePage'] }`

### loadProject

`params: { project: <Project JSON>, slotId?: string }`

- `project` は Project v3（v1/v2も読み込み時に移行される）。形式は
  [PROJECT_FORMAT.md](PROJECT_FORMAT.md) を参照。検証に失敗すると
  `invalid_request` で、エディタ状態は変わらない。
- 投入先の自動保存スロットは既定で `external`。**メインの自動保存
  （`main`）は上書きされない。** 以後の編集の自動保存もそのスロットへ行く。
  `slotId` は `main` 以外の `[a-z0-9][a-z0-9-]{0,31}` のみ有効。`main` 指定や不正な値は
  `invalid_request` で拒否される（丸められない）。
- 投入直前のエディタ状態は自動保存履歴にスナップショットされる。
- 結果：`{ slotId, pages }`（投入先スロットとページ数）

### assemblePage

台本（絵コンテ）から1ページを決定的に組み立てて投入する。生成前に
ネームとセリフを固め、不足分を警告で受け取るための入口。

`params: { script, template?, slotId? }`

```js
script = {
  title: '朝',               // 任意（現在は記録のみ）
  panels: [                  // 最大24コマ、読み順に配置
    {
      scene: '台所、朝',      // 任意。結果の panels にそのまま返る
      characters: ['美咲', '夫'],
      shot: 'close-up',       // 任意。close-up/寄り/アップで吹き出しが細くなる
      dialogue: ['夫：行ってくる', '美咲：気をつけてね'], // 文字列（改行区切り）も可
      image: { src: 'data:image/png;base64,…', name: 'p1.png', width: 832, height: 1216, focalX: 0.5, focalY: 0.3 },
    },
  ],
}
```

- `template`：コマ割りプリセットのID（`preset-08` 等）または名前
  （`2×2` 等）。省略時はコマ数から既定プリセットを選ぶ
  （1:1コマ / 2:上下2分割 / 3:上下3分割 / 4:2×2 / 5:上2・中1・下2 /
  6:2列×3段 / 7:4段交互A / 8:4段交互B / 9:3×3）。
- セリフの「名前：台詞」は、名前がそのコマの `characters` と一致した
  時だけ話者として解釈され、名前部分は吹き出しに入らない。一致しない
  コロン文はセリフそのまま。話者は吹き出しの `speaker` に保存される
  （描画には使われない）。
- 2人コマでは `characters[0]` が右、`characters[1]` が左に立つ前提で、
  尻尾が左右反対向きになる。吹き出しは常に通常の楕円・縦書きで、
  文字量フィット＋読み順の隅配置。叫び・ささやき等は後から変える。
- 画像はコマへcover配置され、焦点（focalX/Y）が保持される。画像なしの
  コマはネーム状態で配置され、必要枚数が `neededImages` に返る。
- 投入先スロットの規則は `loadProject` と同じ（既定 `external`、
  `main` 指定は拒否、投入前状態は履歴へスナップショット）。
- 結果：`{ slotId, preset: {id, name}, warnings, panels, neededImages }`。
  `warnings` は `{ code, message, panelIndex? }` の配列で、codeは
  `slot_shortage`（台本がコマ数超過、超過分は未配置）/ `empty_slot` /
  `missing_image` / `reading_order`（斜め割り）/ `dialogue_long`
  （45字以上）/ `unknown_preset`（既定プリセットで代替）。

### getProject

現在のプロジェクトを返す。結果：`{ project: <Project JSON v3> }`
未配置の素材（ライブラリ登録済み）は含み、参照の切れた画像データは含まない。

### exportPng

`params: { scale?: 1 | 2 | 3 | 4 }`（省略時はエディタの現在の出力倍率）

現在ページをPNG化して返す。ダウンロードは発生しない。

結果：`{ dataUrl, mimeType: 'image/png', byteLength, scale, warning? }`

- `dataUrl` は `data:image/png;base64,…`
- フォント埋め込みに失敗した場合は代替フォントで出力し、`warning` に理由が入る。
- 空データやキャンバス上限超過は `export_failed` になり、成功扱いにはならない。

## 自動保存スロットと履歴

- 自動保存はIndexedDB内の名前付きスロット（`main` が通常編集用、
  `external` が外部投入用）。スロット同士は独立で、片方の保存が他方を消さない。
- 旧形式の自動保存（単一キー）は `main` スロットとして読み込まれる。
- 履歴スナップショットは最大10件、通常保存では60秒に1回まで追加される。
  外部投入の直前など、明示的なスナップショットは間隔に関係なく追加される。
- スロットと履歴の復元は、ページタブの「自動保存」欄から行える。

## セキュリティ上の注意

- 応答はリクエストの送信元ウィンドウへ、その `origin` 宛てに返す。
- `ping` 以外（`loadProject` / `getProject` / `exportPng` / `assemblePage`）は、同一originからの
  呼び出しのみ既定で許可される。別originのホストから使う場合は、エディタの
  URLに `?mpeAllowOrigin=https://host.example` を付けて明示的に許可する
  （繰り返し指定・カンマ区切り可、http/httpsのoriginのみ有効、ワイルドカード不可）。
  許可されていないoriginには `forbidden_origin` を返す。
- 投入先スロットに `main` は指定できない。メイン自動保存は外部投入では
  上書きされない。
