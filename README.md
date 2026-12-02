# Manga Page Editor

AI生成画像を使った漫画ページ編集ツール。React + TypeScript + Viteで構築するWebアプリです。完成品を目標に継続開発しています。

## 開発環境

- Node.js 20以上
- npm

## 起動

```bash
npm install
npm run dev
```

## 検証

```bash
npm run typecheck
npm run build
```

GitHub Actionsでも型チェックとproduction buildを実行する設定です。現時点では依存関係のインストールとビルド成功を確認できていません。

## 現在の実装範囲

- ページキャンバス、白／透明背景切り替え
- 画像読み込み・配置・ドラッグ移動・位置／サイズ／回転の数値調整
- SVGポリゴン領域分割（縦・横・斜めの直線）
- 吹き出し追加・移動・セリフ編集・文字サイズ・縦書き切り替え
- JSONプロジェクト保存／読み込み
- PNG書き出し
- Undo／Redoの基本操作

## 製品仕様と開発状況

- [製品仕様書](docs/PRODUCT_SPEC.md)
- [開発状況・検証記録](docs/DEVELOPMENT_STATUS.md)

## 重要な未実装項目

共有境界線の連動編集、非破壊クリッピング、吹き出し本体とトゲの一体輪郭、日本語組版の精密化、自動保存、複数ページ管理、PSD/ORA/SVG出力、テスト、アクセシビリティ、性能最適化は今後の実装対象です。現在の実装は開発初期段階であり、完成版ではありません。
