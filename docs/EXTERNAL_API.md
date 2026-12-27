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
- `method`：`ping` / `loadProject` / `getProject` / `exportPng`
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

疎通確認。結果：`{ version: 1, methods: ['ping', 'loadProject', 'getProject', 'exportPng'] }`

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

## URLパラメータ投入

リンクを開くだけでプロジェクトを開かせたい場合は、URLに載せる。

```
https://menosgrande.github.io/Manga-Page-Editor/?mpeProject=<base64url>&mpeSlot=<slotId>
```

- `mpeProject`：Project JSONをUTF-8でbase64url符号化したもの。
  上限は符号化後1,500,000文字。大きいプロジェクトは `loadProject` か
  ファイル読み込みを使う。
- `mpeSlot`：投入先の自動保存スロット。省略時は `external`。
  `main` と不正な名前は拒否され、エディタは空白で開いて理由を表示する。
  メインの自動保存は上書きされない。以後の編集の自動保存もそのスロットへ行く。
- 復号・検証に失敗した場合も空白で開き、理由が通知に出る（自動保存は無傷）。

## 自動保存スロットと履歴

- 自動保存はIndexedDB内の名前付きスロット（`main` が通常編集用、
  `external` が外部投入用）。スロット同士は独立で、片方の保存が他方を消さない。
- 旧形式の自動保存（単一キー）は `main` スロットとして読み込まれる。
- 履歴スナップショットは最大10件、通常保存では60秒に1回まで追加される。
  外部投入の直前など、明示的なスナップショットは間隔に関係なく追加される。
- スロットと履歴の復元は、ページタブの「自動保存」欄から行える。
  同じ欄でスロットの作成・保存先の切替・スロット削除・履歴1件削除もできる。
  復元すると復元前の状態が履歴にスナップショットされる。

## セキュリティ上の注意

- 応答はリクエストの送信元ウィンドウへ、その `origin` 宛てに返す。
- `ping` 以外（`loadProject` / `getProject` / `exportPng`）は、同一originからの
  呼び出しのみ既定で許可される。別originのホストから使う場合は、エディタの
  URLに `?mpeAllowOrigin=https://host.example` を付けて明示的に許可する
  （繰り返し指定・カンマ区切り可、http/httpsのoriginのみ有効、ワイルドカード不可）。
  許可されていないoriginには `forbidden_origin` を返す。
- 投入先スロットに `main` は指定できない。メイン自動保存は外部投入では
  上書きされない。
