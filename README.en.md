<a id="readme-top"></a>

<div align="center">

<img src="logo.svg" width="96" height="96" alt="Session Manager Logo" />

# Session Manager · 会话管理

**Archive, search, preview, and export your Google Antigravity conversations**

Workspace browsing · Full-text search · Preview without restoring · Trash · Tag management · Markdown export · Five interface languages

🌐 [简体中文](./README.md) · **English** · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md)

[**📝 Changelog**](./CHANGELOG.md) · [**📦 Releases**](https://github.com/YukiKaguraA/agy-archive-manager/releases) · [**🐛 Issues**](https://github.com/YukiKaguraA/agy-archive-manager/issues)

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
  <img src="docs/screenshots/hero-light.png" width="100%" alt="Session Manager panel preview" />
</picture>

</div>

> **Non-Affiliation Disclaimer**
>
> This is an independent open-source community plugin. It is not affiliated with, sponsored by, or endorsed by Google LLC. “Antigravity” and “Google” are mentioned only to describe compatibility.

---

## ✨ Highlights

- **Workspace browsing**. Library contains Active, Archived, Starred, All, Idle, and Trash. Active opens first and expands the most recently updated workspace. Load up to 50 sessions at a time per workspace.
- **Combined search field**. Type your query and use the dropdown on its right to switch between Exact text and Keywords. Filter by last activity, host group, or tag, and see highlighted matches.
- **Session statistics**. Cards show user turns, steps, file count, and storage size. The Statistics tab shows tool calls, file changes, and token counts when available.
- **Trash**. Moving a session to Trash archives it. Restoring brings back its previous archive status. Trash keeps sessions for seven days by default. Set a retention period from 1 to 365 days in Settings. Shortening it shows the eligible count before scheduled or manually confirmed cleanup.
- **Read without restoring**: Preview past conversations directly. Long replies collapse automatically, and you can switch between formatted and raw views.
- **Changed your mind? Undo**: Archive or restore in batches, archive idle conversations by days inactive, and undo the result.
- **Stay organized**. Pin 📌, star ★, keep notes, and rename sessions inline. The Tags page lets you create, filter by, rename, merge, and remove tags.
- **One-click Markdown export**: Export conversations with their metadata, tags, and notes to `~/Documents/Antigravity-Exports`.
- **Appearance and role names**. In Settings, choose Simplified Chinese, English, Traditional Chinese, Japanese, or Korean, and adjust the accent color, font size, and message card role names.
- **Safe by default**: Running conversations cannot be deleted, SQLite is opened read-only, and local notes are saved atomically.

---

## 🖼️ Screenshots

### 1. 🎬 Quick Tour

Search highlights, `F3` match jump, Statistics, archive & undo, Tags, and live language switching:

<p align="center">
  <img src="docs/screenshots/demo.webp" width="100%" alt="Animated walkthrough of search, preview, statistics, archive undo, and language switching" />
</p>

### 2. Workspace list and conversation preview

In the Active view, the amber **Archive** button is always within reach. Replies taller than 450px collapse with a fade overlay and an **Expand / Collapse** toggle.

<p align="center">
  <img src="docs/screenshots/preview-main.png" width="100%" alt="Active sessions grouped by workspace with statistics on each card" />
</p>

### 3. Archived view and search highlighting

Search inside the Archived view to see highlighted matches, expand the Markdown preview, and use the green **Restore** button to bring a conversation back.

<p align="center">
  <img src="docs/screenshots/preview-archived.png" width="100%" alt="Archived view with search highlighting and Markdown preview" />
</p>

### 4. Feature cheat sheet

Use the top navigation to switch between Library, Tags, and Settings.

| Task | Action | Where |
| :--- | :--- | :--- |
| Find an old conversation | Exact text or Keywords search, expandable workspaces, group / tag filters, and sorting | Top of the panel |
| Filter by activity | Choose Today, This week, Last week, This month, Last month, This year, or Earlier. Weeks start on Monday | All time dropdown |
| Archive / restore | Amber **Archive** / green **Restore**, with undo | Cards, preview toolbar |
| Work in bulk | Select chats to archive or restore. Archived chats can also be moved to Trash | **Batch** button |
| Restore or delete permanently | Select one or more conversations in Trash. Permanent deletion requires confirmation | Trash |
| Clean up idle conversations | Archive conversations idle for 3 / 7 / 14 / 30 days | Idle view |
| Read long conversations | Expand or collapse messages. Use `F3` and `Shift+F3` to move between search matches | Messages |
| Copy a message or turn | Right-click a card and choose **Copy message text** or **Copy full turn**. Collapsed messages are copied in full | Messages |
| View statistics | Inspect turns, tool calls, file changes, and token counts when available | Statistics |
| Manage tags | Create, search, filter by, rename, merge, or remove tags. Add existing tags from **Tags & note** in the preview | Tags or preview |
| Customize role names | Set user and assistant labels for the cards and Markdown exports. Leave either field blank to use the current language's default | Settings → Message Card Role Names |
| Export | Save as `.md`, reveal the file, or open the export folder | Preview toolbar or Settings |
| Open the panel | Left-sidebar entry (CDP) / Plugins menu / chat prompt | Several places |

Workspace order follows the host when available, with unassigned sessions last. In a preview, use `F3` or `Shift+F3` to cycle through search matches and open folded messages. Use **Logs** to open the raw log folder.

The Tags page shows counts by conversation status. Bulk actions skip unresolved local tag conflicts. Right-click selected text or a link to use the host's context menu.

---

## 🔗 Works with Usage Monitor

If you also use [**Usage & Speed Monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor), the **Statistics** tab automatically reads its local token ledger **read-only** with zero configuration:

| Metric | Transcript only (not installed / unrecorded) | With Usage Monitor ledger |
| :--- | :---: | :---: |
| Turns, tool calls, recorded file changes | ✅ | ✅ |
| Input / cache-read / output tokens, cache hit rate, model breakdown | ✅ From transcript (when present) | ✅ From local read-only ledger |
| Thinking vs. response token breakdown | — | ✅ |
| Mean tokens/s, mean TTFT, peak context & ratio | — | ✅ |

<p align="center">
  <img src="docs/screenshots/preview-stats.png" width="100%" alt="Statistics tab showing Usage Monitor ledger token and model breakdown" />
</p>

- The source pill clearly indicates whether metrics come from `Usage Monitor` or `Conversation log`, and distinguishes unrecorded sessions from ledger errors.
- If the ledger is missing, unrecorded, incompatible, or unreadable, the panel warns only on actual ledger errors and falls back cleanly to transcript counts. Session Manager never writes to Usage Monitor data.

> Acknowledgements: Special thanks to [**yuhuan-dev/antigravity-usage-monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor) for maintaining a clean, reliable local usage ledger so Session Manager can display richer per-session token and speed telemetry non-invasively.

---

## 🚀 Quick Start

### Option 1: Install with an AI assistant (Recommended)

If you use Antigravity Agent, Claude Code, Cursor, or another AI assistant, ask it to run:

```bash
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager

# 1. Run the install script for your OS (.\scripts\install.ps1 on Windows)
./scripts/install.sh

# 2. Check that the Sidecar runtime supports node:sqlite (should print "function")
node -e "import('node:sqlite').then(m => console.log(typeof m.DatabaseSync))"
```

Then remind the user to enable **Session Manager (`archive-manager`)** under **Customizations → Plugins**.

### Option 2: Install scripts

**Windows (PowerShell):**

```powershell
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager
.\scripts\install.ps1
```

**macOS / Linux:**

```bash
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager
chmod +x scripts/install.sh
./scripts/install.sh
```

Run the same script again to update to the latest version in your clone. Then enable **Session Manager (`archive-manager`)** under **Customizations → Plugins**, open it from the side panel, or ask the agent to “Open Session Manager”.

---

## 🆕 What's New in v2.5.0

- Added a built-in read-only `history` MCP server with four progressive tools (`list_tags`, `search`, `get_brief`, `read_excerpt`) so agents can search prior chats with automatic redaction (Trash and subagent chats are always excluded).
- Added Settings controls to disable AI history search completely (exposing an empty tool list with zero tool injection and notifying the host) or exclude archived chats.
- Context-limit reminders now include and default to "Do not remind" (`off`), and the `PreInvocation` hook delivers reminders directly through `systemMessage` without `metadata` to avoid host deserialization panics.

[See the full changelog](./CHANGELOG.md)

---

## ❓ FAQ

<details>
<summary><strong>The Session Manager entry does not appear in the left sidebar.</strong></summary>

The left-sidebar entry and archive badge rely on the Chrome DevTools Protocol (CDP). Start Antigravity with `--remote-debugging-port=0`. Without it, you can still open the panel from the Plugins menu or with a chat prompt.

</details>

<details>
<summary><strong>The panel does not open, or I see a <code>node:sqlite</code> error.</strong></summary>

The Sidecar starts with the `node` command, and that Node.js runtime must enable `node:sqlite` by default, for example Node.js 22.13+ (22.x LTS) or Node.js 24 LTS. Use the check command in “Install with an AI assistant” above.

</details>

<details>
<summary><strong>The preview only shows some of the messages.</strong></summary>

The preview prefers `transcript_full.jsonl`, uses `transcript.jsonl` where applicable, and falls back to FTS excerpts when neither is available. Older conversations without full transcripts may show only partial messages or summaries, and the panel tells you when this happens.

</details>

<details>
<summary><strong>Something broke after an Antigravity update.</strong></summary>

Archive operations use Antigravity's internal `ConversationService`, and search and preview read internal data files, so host updates can change these interfaces. Please open an [issue](https://github.com/YukiKaguraA/agy-archive-manager/issues) with your Antigravity version.

</details>

<details>
<summary><strong>Where are exports, tags, and notes stored?</strong></summary>

Exports go to `~/Documents/Antigravity-Exports` by default. Choose a folder or enter an absolute path in Settings. The panel creates one file per export, and the panel can reveal them. The panel writes tags through the host service and reads them back to verify the update. Notes and legacy tag overrides are stored in the Sidecar data directory. Antigravity 2.35.2 can ignore a request to clear the last tag. The panel checks whether the change took effect and retains the local record if it did not.

</details>

---

<details>
<summary><strong>🔧 Requirements and data sources (click to expand)</strong></summary>

- **Google Antigravity**: Targets Antigravity 2.35.0 and uses publicly documented Sidecar support for the panel and process lifecycle. See the [Antigravity Sidecar documentation](https://antigravity.google/docs/sidecars/).
- **Conversation data**: Session operations go through Antigravity's internal `ConversationService`. Search and preview read a SQLite summary index (opened read-only) and transcript files. Antigravity updates can change these interfaces and data formats.
- **Node.js**: The Sidecar command is `node`. The Node.js runtime that Antigravity launches must enable `node:sqlite` by default, for example Node.js 22.13+ on the 22.x LTS line or Node.js 24 LTS. See the [Node.js SQLite documentation](https://nodejs.org/api/sqlite.html).
- **Left-sidebar quick entry (optional)**: Depends on Antigravity's UI and CDP. Start Antigravity with `--remote-debugging-port=0` to use it.

</details>

<details>
<summary><strong>📁 Project layout, tests, and image rendering (click to expand)</strong></summary>

#### Project layout

```text
agy-archive-manager/
├── plugin.json                         # Plugin manifest and metadata
├── agy-market.json                     # AGY Market companion metadata
├── logo.svg                            # Plugin icon
├── README*.md                          # Documentation in five languages
├── CHANGELOG.md                        # Release notes
├── LICENSE                             # MIT License
├── docs/
│   ├── benchmark-v2.3.0.md             # v2.3.0 benchmark report
│   └── screenshots/                    # Hero images, animated tour, and UI screenshots
├── scripts/
│   ├── install.ps1                     # Windows install / update script
│   └── install.sh                      # macOS / Linux install / update script
├── skills/
│   └── archive-manager/
│       └── SKILL.md                    # Chat skill definition
├── sidecars/
│   └── archive_manager/
│       ├── sidecar.json                # Sidecar process and panel entry
│       ├── server.mjs                  # Local HTTP + ConversationService backend
│       ├── server-locale.mjs           # Backend messages and export labels
│       ├── search.mjs                  # Search orchestration and cancellation
│       ├── search-worker.mjs           # FTS5 / streamed full-text worker
│       ├── session-detail-stats.mjs    # Detail statistics and read-only Usage Monitor reader
│       ├── sidebar_injector.mjs        # Optional left-sidebar entry (CDP)
│       └── index.html                  # Two-pane management panel
├── tools/
│   ├── lib/
│   │   └── panel-harness.mjs           # Shared browser & mock data harness
│   ├── benchmark-history.mjs           # 10k-chat history benchmark script
│   ├── render-hero.mjs                 # Renders static hero & panel screenshots
│   └── render-demo.mjs                 # Records the light animated WebP tour
└── test/                               # Local regression tests
```

#### Local regression tests

Requires Node.js 22.15+ on the 22.x LTS line or Node.js 24 LTS. Run from the repository root:

```sh
node --test
```

The tests use mock Antigravity services and temporary conversation data.

#### Re-rendering screenshots and animated tour

After changing the panel UI, regenerate the screenshots and `demo.webp` with a local Chrome or Edge:

```sh
node tools/render-hero.mjs
node tools/render-demo.mjs
# If no browser is found automatically:
node tools/render-hero.mjs --browser "/path/to/chrome"
```

</details>

---

## 📄 License

Licensed under the [MIT License](./LICENSE).

<p align="right"><a href="#readme-top">⬆ Back to top</a></p>
