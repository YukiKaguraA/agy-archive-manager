<a id="readme-top"></a>

<div align="center">

<img src="logo.svg" width="96" height="96" alt="セッション管理 Logo" />

# セッション管理 · Session Manager

**Google Antigravity のセッションを検索、プレビュー、アーカイブし、Markdown に書き出す管理パネル**

ワークスペース表示 · 全文検索 · 復元なしプレビュー · ごみ箱 · タグ管理 · Markdown 書き出し · 5 言語対応

🌐 [简体中文](./README.md) · [English](./README.en.md) · [繁體中文](./README.zh-TW.md) · **日本語** · [한국어](./README.ko.md)

[**📝 変更履歴**](./CHANGELOG.md) · [**📦 リリース**](https://github.com/YukiKaguraA/agy-archive-manager/releases) · [**🐛 問題報告**](https://github.com/YukiKaguraA/agy-archive-manager/issues)

<p>
  <a href="https://github.com/YukiKaguraA/agy-archive-manager/releases"><img src="https://img.shields.io/github/v/release/YukiKaguraA/agy-archive-manager?style=flat-square&color=3186ff&label=Release" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/Antigravity-%E2%89%A5%202.35.0-0f172a?style=flat-square" alt="Antigravity 2.35.0+" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-1e293b?style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/badge/Node.js-22.13%2B%20%7C%2024%20LTS-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 22.13+ or 24 LTS" />
  <img src="https://img.shields.io/badge/i18n-5_languages-8b5cf6?style=flat-square" alt="简体中文 | English | 繁體中文 | 日本語 | 한국어" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-2563eb?style=flat-square" alt="License: MIT" /></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/hero-light.png" />
  <img src="docs/screenshots/hero-light.png" width="100%" alt="セッション管理パネル。既定ではアクティブ一覧を表示" />
</picture>

</div>

> **非公式コミュニティプロジェクトに関する免責事項 (Non-Affiliation Disclaimer)**
>
> Google Antigravity 向けの独立したコミュニティ製プラグインであり、Google LLC とは提携・後援・公式承認の関係にありません。記載の「Antigravity」および「Google」は互換性説明のための表記です。画面は簡体字中国語、英語、繁体字中国語、日本語、韓国語に対応し、選んだ言語を記憶します。セッション名、メッセージ、タグ、メモは原文のまま表示します。

---

## 🎬 デモ

検索ハイライト、`F3` ジャンプ、詳細統計、アーカイブと元に戻す、タグ管理、言語切り替えまでの一連の流れ：

<p align="center">
  <img src="docs/screenshots/demo.webp" width="100%" alt="検索・プレビュー・詳細統計・アーカイブ取り消し・言語切り替えの操作デモ" />
</p>

---

## ✨ パネルの使い方

上部の「会話ライブラリ」「タグ」「設定」で画面を切り替えます。会話ライブラリには「アクティブ」「アーカイブ済み」「お気に入り」「すべて」「長期未使用」「ごみ箱」が並びます。起動時は「アクティブ」を開き、最も新しく更新されたワークスペースを展開します。各ワークスペースは一度に最大 50 件を読み込みます。カードにはユーザーのターン数、ステップ数、ファイル数、セッションの保存容量が表示されます。

| 目的 | 操作 |
| --- | --- |
| 過去のセッションを探す | 検索欄の右側で原文の一部または複数キーワードの検索を選びます。ワークスペースを展開し、グループやタグでも絞り込めます。該当箇所は強調表示されます。 |
| 最終アクティブ日時で絞り込む | 「すべての期間」から今日、今週、先週、今月、先月、今年、それ以前を選びます。週の始まりは月曜日です。 |
| アーカイブ・復元する | セッションカードまたはプレビュー上部から操作します。一括アーカイブや一括復元も取り消せます。 |
| ゴミ箱を使う | ゴミ箱に移動するとセッションはアーカイブされます。復元すると元のアーカイブ状態に戻り、確認して完全に削除することもできます。既定の保存期間は 7 日です。設定で 1〜365 日を指定できます。期間を短くすると対象件数が表示され、定期チェックまたは手動確認で削除されます。 |
| 使っていないセッションを整理する | 未使用のセッションを 3、7、14、30 日で絞り込み、一括でアーカイブできます。実行直前に各セッションの状態を再確認します。 |
| 長い会話を読む | Markdown 表示と原文表示を切り替えられます。長いメッセージは必要に応じて展開できます。`F3` と `Shift+F3` で次または前の検索結果に移動します。 |
| メッセージやターンをコピーする | カードを右クリックし、「このメッセージ全文をコピー」または「このターン全体をコピー」を選びます。折りたたまれているメッセージも全文をコピーできます。 |
| 詳細統計を確認する | 「詳細統計」を開くと、ターン数、ツールの呼び出し、変更されたファイル、取得できるトークン数が表示されます。 |
| タグを管理する | 「タグ」から作成、検索、絞り込み、名前変更、統合、削除ができます。プレビューの「タグとメモ」から既存のタグを追加できます。 |
| メッセージカードの表示名を変更する | 「設定 → メッセージカード表示名」でユーザー側とアシスタント側の名前を変更します。カードと Markdown の書き出しに反映されます。空欄にすると現在の言語の既定名に戻ります。 |
| 整理して書き出す | ピン留め、スター、名前変更、タグ、メモを使えます。Markdown にはセッション情報、本文の取得元、タグ、メモが含まれます。 |

<p align="center">
  <img src="docs/screenshots/preview-archived.png" width="100%" alt="アーカイブ済みセッションの検索結果、会話プレビュー、復元ボタン" />
</p>

ワークスペースはホストのプロジェクト順を優先し、未割り当ては末尾に表示されます。プレビューでは `F3` と `Shift+F3` で検索結果を循環し、該当する折りたたみメッセージを開けます。ログフォルダーも開けます。タグにはセッションの状態別件数が表示され、ローカルとホストのタグが異なるセッションは一括操作の対象から外れます。選択したテキストやメッセージ内のリンクを右クリックすると、ホストのメニューが表示されます。

---

## 🔗 Usage Monitor との連携

[**Usage & Speed Monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor) を併用している場合、プレビューの「詳細統計」がローカル台帳を**読み取り専用**で自動参照し、設定なしで利用できます：

| 指標 | 会話ログのみ（未導入 / 未登録） | Usage Monitor 台帳と連携 |
| :--- | :---: | :---: |
| ターン数、ツール呼び出し、ファイル変更 | ✅ | ✅ |
| 入力 / キャッシュ読み取り / 出力トークン、キャッシュヒット率、モデル別内訳 | ✅ 会話ログから取得（記録がある場合） | ✅ ローカル台帳から取得 |
| 思考 / 応答トークン内訳 | — | ✅ |
| 平均 Token/s、平均 TTFT、最大コンテキスト使用量・比率 | — | ✅ |

<p align="center">
  <img src="docs/screenshots/preview-stats.png" width="100%" alt="詳細統計：Usage Monitor ローカル台帳のトークンとモデル別内訳" />
</p>

- 統計カード上部のバッジに取得元（`Usage Monitor` または「会話ログ」）が表示され、台帳未登録のセッションと台帳エラーを区別します。
- 台帳が存在しない、未登録、互換性がない、または読み込めない場合は、エラー時のみ警告を表示し会話ログの値へ安全にフォールバックします。Usage Monitor のデータへ書き込みを行うことはありません。

> 謝辞：明快で安定したローカル利用台帳フォーマットを提供している [**yuhuan-dev/antigravity-usage-monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor) に感謝いたします。この連携により、非侵襲のままセッション単位のトークンと速度統計をより詳しく可視化できています。

---

## 🆕 v2.5.0 の変更点

- 読み取り専用の `history` MCP サーバーを内蔵し、段階的に過去の会話を検索・要約・抜粋できる 4 つのツール（`list_tags`、`search`、`get_brief`、`read_excerpt`）を追加しました（自動マスク対応、ごみ箱とサブエージェント会話は常に除外）。
- 設定画面に AI 履歴検索のスイッチを追加し、オフにするとツール定義を空にしてホストへ通知（ツール注入ゼロ）できるほか、アーカイブ済み会話の除外も個別に切り替えられます。
- コンテキスト上限リマインダーに「通知しない」（`off`）を追加して既定値とし、`PreInvocation` フックで `systemMessage.metadata` を省いてホスト側のデシリアライズ異常を回避しました。

[変更履歴の詳細](./CHANGELOG.md)

---

## 🚀 インストールと更新

Antigravity 2.35.0 以降に対応します。Sidecar から `node:sqlite` を読み込める Node.js が必要です。Node.js 22.13 以降の 22.x LTS または 24 LTS を使用してください。

### 方法 1：AI アシスタントでインストール（推奨）

Antigravity Agent、Claude Code、Cursor などの AI アシスタントを使う場合は、次の手順を実行するよう依頼してください：

```bash
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager

# 1. OS に合ったインストールスクリプトを実行（Windows は .\scripts\install.ps1）
./scripts/install.sh

# 2. Sidecar 実行環境の node:sqlite 対応を確認（function と出力されれば正常）
node -e "import('node:sqlite').then(m => console.log(typeof m.DatabaseSync))"
```

その後、Antigravity の **Customizations → Plugins** で **会话管理 (Session Manager)** を有効化します。

### 方法 2：インストールスクリプト

**Windows（PowerShell）**

```powershell
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager
.\scripts\install.ps1
```

**macOS / Linux**

```bash
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager
chmod +x scripts/install.sh
./scripts/install.sh
```

ローカルのソースから更新するときも、同じスクリプトを実行してください。導入後、**Customizations → Plugins** で **会话管理 (Session Manager)** を有効にし、右側のプラグインメニューから開きます。言語はパネルの「設定」で変更できます。

---

## ❓ よくある質問

**左サイドバーにボタンが表示されません**

左サイドバーのボタンとアーカイブ件数バッジには Chrome DevTools Protocol（CDP）が必要です。使用するときは Antigravity を `--remote-debugging-port=0` で起動してください。右側のプラグインメニューからもパネルを開けます。

**パネルが開きません。SQLite のエラーが出ます**

Sidecar が使う Node.js で `node:sqlite` が利用できるか確認します。上の「方法 1：AI アシスタントでインストール」にある確認コマンドが `function` を出力すれば利用できます。

**古いセッションで一部のメッセージしか表示されません**

プレビューは `transcript_full.jsonl` を優先して読み込み、利用できる場合は `transcript.jsonl` と照合します。両方から本文を取得できない場合は、全文検索インデックスにある抜粋を表示し、会話の一部であることを知らせます。

**書き出したファイル、タグ、メモはどこにありますか**

Markdown の既定の出力先は `~/Documents/Antigravity-Exports` です。設定からフォルダーを選ぶか、絶対パスを入力できます。書き出すたびに別のファイルが作られ、パネルからファイルの場所を表示できます。タグはホスト側で更新し、取得し直して反映を確認します。メモと旧版のローカルタグ情報は Sidecar のデータフォルダーに保存されます。ローカルとホストのタグが異なる場合は、プレビューで両方を確認して採用するタグを選べます。Antigravity 2.35.2 では最後のタグの削除が反映されない場合があります。その際は結果を通知し、ローカルの記録を保持します。

**Antigravity の更新後、一部の機能が動きません**

アーカイブなどの操作にはホスト内部の `ConversationService` を使います。検索は SQLite インデックスを読み取り専用で参照し、プレビューは会話ログを読み込みます。更新後の問題を報告する際は Antigravity のバージョンを添えてください。[問題を報告する](https://github.com/YukiKaguraA/agy-archive-manager/issues) · [Sidecar のドキュメント](https://antigravity.google/docs/sidecars/)

---

## 🛠️ 開発とテスト

リポジトリのルートで `node --test` を実行します。テストは模擬サービスと一時データを使用します。推奨するテスト環境は Node.js 22.15 以降の 22.x LTS または 24 LTS です。画面の変更後は `node tools/render-hero.mjs` と `node tools/render-demo.mjs` で静止画プレビューとデモアニメーションを再生成できます。[履歴検索のベンチマーク](https://github.com/YukiKaguraA/agy-archive-manager/blob/v2.3.0/docs/benchmark-v2.3.0.md)

---

## 📄 ライセンス

本プロジェクトは [MIT License](./LICENSE) の下で公開されています。

<p align="right"><a href="#readme-top">⬆ トップへ戻る</a></p>
