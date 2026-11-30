# PocketSketch DAW 開発プロジェクト ルール

## 技術構成・制約
- React + TypeScript + Vite + Tailwind CSS + PWA（オフライン対応 Web アプリ）構成を維持する。
- スマートフォン（特に iPhone 縦画面・片手持ち／右手親指操作）でのタッチ操作・スクロール・タップ入力が快適に動作することを最優先とする。
- 本番ビルド成果物（`dist/`）は `systemd --user` の `pocketsketch-web.service`（`127.0.0.1:8081` 限定）＋ Tailscale Serve（`https://ubuntu-kish.tailcf8e92.ts.net:8444`・tailnet 限定 HTTPS）から配信されるため、コード変更後は必ず `npm run build` で `dist/` を更新する。
- Node.js は `~/.local/node/bin` に配置されているため、コマンド実行時は `export PATH="$HOME/.local/node/bin:$PATH"` を適用する。

## 作業完了時の必須フロー
機能追加や修正の指示を受けた際は、以下の手順を最後まで実行してから完了報告を行うこと：
1. 変更内容が `SPEC.md` の仕様と矛盾していないか確認し、仕様変更がある場合は先に `SPEC.md` を更新する。
2. `npm test` および `npm run build` を実行し、全テスト通過・型エラー 0・ビルド成功を確認する。
3. `git status` と `git diff` で不要なファイルが含まれていないか確認する。
4. 変更内容を分かりやすい日本語メッセージで `git add .` および `git commit` する。
5. `git push origin main` で GitHub へ最新の履歴を反映する。
6. （指示があった場合、または大きな機能追加の区切りで）`rclone sync /home/navy/pocketsketch-daw gdrive:pocketsketch-daw-backup/latest --exclude ".git/**" --exclude "node_modules/**"` で Google ドライブへバックアップを取る。
