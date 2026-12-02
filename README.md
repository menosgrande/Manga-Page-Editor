# Manga Page Editor

AI生成画像を使った漫画ページ編集ツール。React + TypeScript + Viteで構築するWebアプリです。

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

## 現在の実装範囲

- ページキャンバスと透明／白背景切り替え
- 画像の読み込み・配置・ドラッグ移動・数値による位置／サイズ／回転調整
- SVGポリゴン分割によるコマ領域分割（縦・横・斜めの任意直線）
- 吹き出し追加・移動・セリフ編集・文字サイズ・縦書き切り替え
- JSON形式のプロジェクト保存／読み込み
- PNG書き出し
- Undo／Redoの基本操作

## 製品仕様と開発状況

- [製品仕様書](docs/PRODUCT_SPEC.md)
- [開発状況・検証記録](docs/DEVELOPMENT_STATUS.md)

## 開発上の注意

現在の実装は初期土台であり、完成版ではありません。特に共有境界線の連動編集、非破壊クリッピング、吹き出し輪郭とトゲの一体化、日本語組版、自動保存、複数ページ、PSD/ORA/SVG出力、テスト、アクセシビリティ、性能最適化は今後の実装対象です。
