<a id="readme-top"></a>

<div align="center">

<img src="logo.svg" width="96" height="96" alt="セッション管理 Logo" />

# セッション管理 · Session Manager

**Google Antigravity のセッションを検索、プレビュー、アーカイブし、Markdown に書き出す管理パネル**

ワークスペース表示 · 全文検索 · 復元なしプレビュー · 引き継ぎと分岐 · AI 読み取り専用履歴 MCP · ごみ箱 · Markdown 一括書き出し · 5 言語対応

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

ワークスペースとアクティビティ要約、検索ハイライト、`F3` ジャンプ、詳細統計、マスク済み引き継ぎダイアログ、アーカイブと元に戻す、タグ管理、AI 履歴 MCP・リマインダー設定、言語切り替えまでの一連の流れ：

<p align="center">
  <img src="docs/screenshots/demo.webp" width="100%" alt="検索ハイライト・F3 ジャンプ・詳細統計・引き継ぎダイアログ・アーカイブ取り消し・MCP とリマインダー設定・言語切り替えの操作デモ" />
</p>

---

## ✨ パネルの使い方

上部の「会話ライブラリ」「タグ」「設定」で画面を切り替えます。会話ライブラリには「アクティブ」「アーカイブ済み」「お気に入り」「すべて」「長期未使用」「ごみ箱」が並びます。起動時は「アクティブ」を開き、最も新しく更新されたワークスペースを展開します。各ワークスペースは一度に最大 50 件を読み込みます。カードにはユーザーのターン数、ステップ数、ファイル数、セッションの保存容量が表示されます。

| 目的 | 操作 |
| --- | --- |
| 過去のセッションを探す | 原文の一部または複数キーワード検索に加え、「すべて / タイトルとメモ / 自分の発言 / アシスタントの返信」で範囲を絞り込み、本文一致は最大 3 件まで抜粋を展開して該当箇所へ直接ジャンプできます。 |
| 最終アクティブ日時・日付で絞り込む | 「すべての期間」から今日、今週、先週、今月、先月、今年、それ以前、または任意のローカル日付範囲を指定します。 |
| 新規作成・別ウィンドウで引き継ぐ | 上部の「+ 新規」またはプレビューの「↪ 移動・続きから」で、ワークスペースや公式モデルを選び、マスク済みの引き継ぎ要約を編集して新しい会話を作成できます。 |
| 途中のメッセージから分岐する | Antigravity v2.39 以降では右クリックメニューの「Antigravity で分岐」から標準 Fork（Git Worktree 対応）へ直接移動でき、分岐先には「🌿 分岐元」バッジが表示されます。「メッセージ引き継ぎ分岐」は既定でオンのまま（v2.5.0 と同じ動作）で、設定からオフにもできます。 |
| 分岐関係をたどる | 「分岐元」や派生した分岐から、元の会話と分岐先の間を移動できます。「分岐のみ」で絞り込み、「サイズの大きい順」で並べ替えられます。 |
| アシスタントの実行履歴を見る | アシスタント返信の下にある折りたたみ要約を開くと、ツール呼び出し・変更ファイル・マスク済みコマンドを確認できます。 |
| アーカイブ・復元する | セッションカードまたはプレビュー上部から操作します。一括アーカイブや一括復元も取り消せます。 |
| ゴミ箱を使う | ゴミ箱に移動するとセッションはアーカイブされます。復元すると元のアーカイブ状態に戻り、確認して完全に削除することもできます。既定の保存期間は 7 日です。設定で 1〜365 日を指定できます。期間を短くすると対象件数が表示され、定期チェックまたは手動確認で削除されます。 |
| 使っていないセッションを整理する | 未使用のセッションを 3、7、14、30 日で絞り込み、一括でアーカイブできます。実行直前に各セッションの状態を再確認します。 |
| 長い会話を読む・タイムライン | 右側のレスポンシブなタイムライン、質問目次、前の位置へ戻る、発言者フィルターに対応し、前回の閲覧位置を自動復元します（設定でオフ・消去可）。`F3` / `Shift+F3` で検索ヒットを巡回できます。 |
| メッセージのブックマークとお気に入り | 個別メッセージにローカルのブックマーク・名前・メモを保存し（本文は保存しない）、「お気に入り」から会話を横断して直接ジャンプできます。アーカイブ後も保持され、ゴミ箱では非表示になります。 |
| キーボードで操作する | `/` で検索に移動し、`↑` / `↓` または `j` / `k` で会話を選択できます。`1` / `2` で本文と統計を切り替え、`Esc` で現在の操作を閉じます。 |
| メッセージやターンをコピーする | カードを右クリックし、「このメッセージ全文をコピー」または「このターン全体をコピー」を選びます。折りたたまれているメッセージも全文をコピーできます。 |
| 詳細統計を確認・コピーする | 「詳細統計」でターン数、ツール呼び出し、変更したファイル、取得できるトークン・換算費用を確認し、Markdown 形式の概要をコピーできます。 |
| タグを管理する | 「タグ」から作成、検索、絞り込み、名前変更、統合、削除、タグ別一括書き出しができます。プレビューの「タグとメモ」から既存タグを追加できます。 |
| 書き出し・抜粋書き出し・一括書き出し | 単体 `.md` 出力、選択メッセージ・ターン・発言者・横断ブックマークの抜粋 Markdown 書き出し（保存前に検証）、または `index.md` 付き一括書き出しに対応。設定で認証情報マスク、YAML Frontmatter、アシスタント操作概要を有効にできます。 |
| プレリリース版の購読 | 既定は安定版のみ追跡します。「設定 → プラグイン更新」でプレリリース購読をオンにすると RC を別枠で確認でき、RC のインストール時は常に対象バージョンの明示的な確認が必要です。 |
| AI に過去の会話を検索させる | チャットから過去ログ検索を依頼すると、ローカルの読み取り専用 `history` MCP がマスク済み要約を段階取得します。「設定 → AI 履歴検索」からいつでもオフにできます。 |
| コンテキスト上限リマインダー | 既定では「通知しない」。「設定 → コンテキスト上限リマインダー」で競合プラグインへの自動譲歩や常時オン、しきい値を設定できます。 |
| ストレージ容量チェック | 「設定 → 会話ストレージのチェック」で容量とメモリの使用量を読み取り専用で確認できます。上位 10 件ではログを開くか、孤立したデータを含め、残っているファイルの場所を開けます。 |
| メッセージカードの表示名を変更する | 「設定 → メッセージカード表示名」でユーザー側とアシスタント側の名前を変更します。カードと Markdown の書き出しに反映されます。空欄にすると現在の言語の既定名に戻ります。 |

<p align="center">
  <img src="docs/screenshots/preview-archived.png" width="100%" alt="アーカイブ済みセッションの検索結果、会話プレビュー、復元ボタン" />
</p>

ワークスペースはホストのプロジェクト順を優先し、未割り当ては末尾に表示されます。プレビューでは `F3` と `Shift+F3` で検索結果を循環し、該当する折りたたみメッセージを開けます。ログフォルダーも開けます。タグにはセッションの状態別件数が表示され、ローカルとホストのタグが異なるセッションは一括操作の対象から外れます。選択したテキストやメッセージ内のリンクを右クリックすると、ホストのメニューが表示されます。

---

## 🔗 Usage Monitor・AGY-Context との連携

「詳細統計」は [**Usage & Speed Monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor) または [**AGY-Context (antigravity-context-viewer)**](https://github.com/elviscjn-cjn/antigravity-context-viewer) のローカル台帳を**読み取り専用**で自動参照します。両方に記録がある場合は有効なステップ数の多い方を採用し、同数なら Usage Monitor を優先します。AGY-Context の索引が有効な場合は、選択した会話のバイト範囲だけを読み込みます。

| 指標 | 会話ログのみ | ローカル台帳と連携 |
| :--- | :---: | :---: |
| ターン数、ツール呼び出し、ファイル変更 | ✅ | ✅ |
| 入力 / キャッシュ読み取り / 出力トークン、キャッシュヒット率、モデル別内訳 | ✅ 会話ログから取得（記録がある場合） | ✅ ローカル台帳から取得 |
| 思考 / 応答トークン内訳 | — | ✅ |
| 平均 Token/s、平均 TTFT | — | ✅ 記録がある場合 |
| 最大コンテキスト使用量、圧縮回数 | ✅ ログに記録がある場合 | ✅ 最大値は台帳、圧縮回数は会話ログで補完可能 |
| API 換算費用、キャッシュによる節約額、参考通貨 | — | ✅ 費用や単価が記録されている場合。通貨換算はローカルの為替キャッシュを使用 |

<p align="center">
  <img src="docs/screenshots/preview-stats.png" width="100%" alt="詳細統計：Usage Monitor ローカル台帳のトークンとモデル別内訳" />
</p>

- 統計カード上部のバッジで取得元（`Usage Monitor`、`AGY-Context`、または「会話ログ」）を確認できます。台帳未登録と台帳エラーは区別して表示します。
- API 換算費用は単価が判明している使用量から見積もり、通貨換算にはローカルの為替キャッシュを使います。実際の請求額やサブスクリプション枠はサービス提供元で確認できます。
- どちらの台帳にも利用できる記録がない場合は、会話ログの値を使用します。どちらの台帳も読み取り専用です。

> 謝辞：明快で安定したローカル利用台帳フォーマットを提供している [**yuhuan-dev/antigravity-usage-monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor) に感謝いたします。この連携により、非侵襲のままセッション単位のトークンと速度統計をより詳しく可視化できています。

---

## 🤝 Obsidian Prism との協調（競合なし）

本プラグインは [**Obsidian Prism**](https://github.com/RMvdesi/obsidian-prism) と役割を明確に分けており、競合なく併用できます：

- **コンテキスト通知の自動譲歩**：「競合プラグインに自動譲歩 (`auto`)」モードでは、有効化された Obsidian Prism の `Ch24 contextGuard` を自動検知して譲り、重複通知を防ぎます。
- **ストレージ診断のバナー非重複**：本プラグインは設定画面からの手動・**読み取り専用**診断のみを提供し（システムの使用可能メモリおよび Prism の `conversations_archive/` コールドアーカイブ件数・サイズ・実行中状態を読み取り専用で表示）、ホスト側へ二重の警告バナーを出すことはありません。
- **おすすめの併用**：常駐型の**メモリ・会話ストレージ健全性ガード**（OS・言語サーバーのメモリ監視、段階的なアイドル通知、オフラインのコールドアーカイブ整理）を活用したい場合は、[**Obsidian Prism**](https://github.com/RMvdesi/obsidian-prism) との併用をおすすめします。

---

## 🆕 v2.6.0 の変更点

- **AGY-Context・Usage Monitor 両台帳の読み取り専用連携**：詳細統計が両ローカル台帳を自動認識して有効ステップ数の多い方を採用・出典表示し、会話ログのみの場合も最大コンテキストと圧縮回数を表示、さらに Markdown 統計概要のワンクリックコピーを追加しました。
- **検索範囲・日付フィルター、双方向分岐ナビとショートカット**：タイトル・メモ / 自分の発言 / アシスタント返信での絞り込み、ローカル日付範囲指定、最大 3 件の本文抜粋展開＆直接ジャンプに対応；親・子分岐の双方向移動、「分岐のみ」絞り込み、「サイズの大きい順」並べ替え、`/`・`j`/`k`・`1`/`2`・`Esc` ショートカットを追加しました。
- **タイムライン、閲覧位置の記憶とメッセージブックマーク**：プレビュー右側に質問単位のタイムライン、質問目次、前の位置へ戻る、発言者フィルター、および前回の閲覧位置の自動復元（本文非保存・設定でオフ/消去可）を追加し、メッセージ単位のローカルブックマークとお気に入り横断検索に対応しました。
- **抜粋 Markdown 書き出し、ストレージ上位 10 件の場所を開く機能とプレリリース購読**：選択メッセージ・ターン・発言者・複数会話のブックマークを事前検証付きで Markdown に統合書き出しでき、通常書き出しにもアシスタント活動概要オプションを追加；ストレージ診断上位 10 件のファイル位置表示と、既定オフのプレリリース（Pre-release）購読トグルを設定に追加しました。

[変更履歴の詳細](./CHANGELOG.md)

---

## 🚀 インストールと更新

Antigravity 2.35.0 以降に対応します。Sidecar から `node:sqlite` を読み込める Node.js が必要です。Node.js 22.13 以降の 22.x LTS または 24 LTS を使用してください。

### 方法 1：AGY Market からワンクリック導入（推奨）

[**AGY Market**](https://github.com/azwosile/agy-market) サイドバーで `archive-manager`（セッション管理）を検索して導入するか、以下を実行します：

```bash
npx --yes github:azwosile/agy-market add https://github.com/YukiKaguraA/agy-archive-manager
```

導入後、Antigravity の **Customizations → Plugins** で **会话管理 (Session Manager)** を有効化します。アップデートも AGY Market サイドバーから直接実行できます。

### 方法 2：AI アシスタントでインストール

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

### 方法 3：インストールスクリプト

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

## 🔒 権限とセキュリティ（Hooks・ローカル Stdio MCP）

本プラグインは **サードパーティ npm 依存ゼロ**（Node.js 標準機能のみ）、リモート MCP エンドポイントなし、会話データの外部送信なしです：

| コンポーネント | 既定状態 | 外部通信 | 無効化方法 |
| :--- | :--- | :---: | :--- |
| **Sidecar パネル** | 有効化後に必要時起動 | 任意の GitHub Release 確認のみ | プラグインを無効化 |
| **ライフサイクル Hooks** | **既定オフ（`off`）** | なし | 設定で「通知しない」を維持/選択 |
| **ローカル Stdio MCP (`history`)** | 既定オン（読み取り専用 4 ツール） | なし | 設定でワンクリック無効化（注入ゼロ） |

<p align="center">
  <img src="docs/screenshots/preview-settings.png" width="100%" alt="設定画面のコンテキスト上限リマインダーと AI 履歴検索（MCP ツール）設定カード" />
</p>

- **Sidecar パネル**（`sidecar.json`、`server.mjs`）：ユーザー操作時のみローカル `ConversationService` を呼び出し、SQLite は読み取り専用、メモ・設定は専用データ領域へ原子的に保存します。
- **ライフサイクル Hooks**（`hooks.json`、`hooks/*.mjs`）：既定は `off` で即座に `{}` を返します。現在の会話ログ末尾のみ読み取り専用（シンボリックリンク拒否）、重複抑止状態（最大 50 件）のみ専用データ領域へ記録し、入力は `1 MiB`・`1200ms` 上限（ホスト上限 `5s`）で例外時は常に **fail-open**（`{}` 返却）のため対話を妨げません。
- **ローカル Stdio MCP (`history`)**（`mcp_config.json`、`history-mcp.mjs`、`history-query.mjs`）：4 ツール（`list_tags`・`search`・`get_brief`・`read_excerpt`）すべて読み取り専用・非破壊として宣言。SQLite は毎回即クローズし、自動認証情報マスクおよびごみ箱・サブエージェントの強制除外を行います。設定ファイル破損時は **fail-closed** で公開を拒否し、設定をオフにすると空の `tools/list` を返してホストへ通知、`SKILL.md` でもシェル経由の回避スキャンを禁止します。

---

## ❓ よくある質問

**左サイドバーにボタンが表示されません**

左サイドバーのボタンとアーカイブ件数バッジには Chrome DevTools Protocol（CDP）が必要です。使用するときは Antigravity を `--remote-debugging-port=0` で起動してください。右側のプラグインメニューからもパネルを開けます。

**パネルが開きません。SQLite のエラーが出ます**

Sidecar が使う Node.js で `node:sqlite` が利用できるか確認します。上の「方法 2：AI アシスタントでインストール」にある確認コマンドが `function` を出力すれば利用できます。

**古いセッションで一部のメッセージしか表示されません**

プレビューは `transcript_full.jsonl` を優先して読み込み、利用できる場合は `transcript.jsonl` と照合します。両方から本文を取得できない場合は、全文検索インデックスにある抜粋を表示し、会話の一部であることを知らせます。

**書き出したファイル、タグ、メモはどこにありますか**

Markdown の既定の出力先は `~/Documents/Antigravity-Exports` です。設定からフォルダーを選ぶか絶対パスを入力でき、認証情報マスクや YAML Frontmatter（Obsidian 対応、既定オフ）も有効にできます。単体書き出しは個別ファイル、一括書き出しは `index.md` 付きの専用フォルダーを作成します。タグはホスト側で更新して取得し直し、メモと旧版のローカルタグ情報は Sidecar のデータフォルダーに保存されます。Antigravity 2.35.2 で最後のタグ削除が反映されない場合は結果を通知しローカル記録を保持します。

**コンテキスト上限リマインダーが表示されない・他プラグインと併用したい場合は？**

`v2.5.0` より既定は **「通知しない (`off`)」** です。利用する場合は **「設定 → コンテキスト上限リマインダー」** で **「競合プラグインに自動譲歩 (`auto`)」** または **「常にオン (`on`)」** に切り替えてください。自動譲歩では他の有効なコンテキスト監視フックを検知すると自動で譲り、警告（50–95%、既定 75%）・緊急（60–98%、既定 90%）・快適上限（既定 400,000 トークン）および通知方法を設定できます。

**AI による読み取り専用履歴検索の使い方・無効化・切り替えが反映されない場合は？**

有効時はチャットで過去の会話を尋ねるだけで、`history` MCP が `list_tags` → `search` → `get_brief` → `read_excerpt` の順にマスク済み要約と抜粋（既定上限 4,000 文字）を取得します。**「設定 → AI 履歴検索（MCP ツール）」** の主スイッチをオフにするとツール一覧が空（`[]`、ツール注入ゼロ）となり `v2.4.3` 相当へ戻せます（ごみ箱とサブエージェントは常に除外）。切り替え後に開いている会話が古い一覧をキャッシュしている場合は**新しい会話を開いてください**（初回導入時は必要に応じて Antigravity を一度再起動）。

**Antigravity の更新後、一部の機能が動きません**

アーカイブなどの操作にはホスト内部の `ConversationService` を使います。検索は SQLite インデックスを読み取り専用で参照し、プレビューは会話ログを読み込みます。更新後の問題を報告する際は Antigravity のバージョンを添えてください。[問題を報告する](https://github.com/YukiKaguraA/agy-archive-manager/issues) · [Sidecar のドキュメント](https://antigravity.google/docs/sidecars/)

---

## 🛠️ 開発とテスト

リポジトリのルートで `node --test` を実行します。テストは模擬サービスと一時データを使用します。推奨するテスト環境は Node.js 22.15 以降の 22.x LTS または 24 LTS です。[履歴検索のベンチマーク](https://github.com/YukiKaguraA/agy-archive-manager/blob/v2.3.0/docs/benchmark-v2.3.0.md)

---

## 📄 ライセンス

本プロジェクトは [MIT License](./LICENSE) の下で公開されています。

<p align="right"><a href="#readme-top">⬆ トップへ戻る</a></p>
