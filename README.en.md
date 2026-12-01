<div align="center">

<img src="logo.svg" width="96" height="96" alt="Session Manager Logo" />

# Session Manager · 会话管理

**Archive, search, preview, and export your Google Antigravity conversations**

Workspace browsing · Full-text search · Preview without restoring · Trash · Tag management · Markdown export · Five interface languages

[**简体中文**](./README.md) · [**English**](./README.en.md) · [**繁體中文**](./README.zh-TW.md) · [**日本語**](./README.ja.md) · [**한국어**](./README.ko.md) · [**Changelog**](./CHANGELOG.md) · [**Releases**](https://github.com/YukiKaguraA/agy-archive-manager/releases) · [**Issues**](https://github.com/YukiKaguraA/agy-archive-manager/issues)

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

<sub>Rendered from this repository's panel source by <code>tools/render-hero.mjs</code>. The light and dark versions follow your GitHub theme. All conversations shown are fictional.</sub>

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

### 1. Workspace list and conversation preview

In the Active view, the amber **Archive** button is always within reach. Replies taller than 450px collapse with a fade overlay and an **Expand / Collapse** toggle.

<p align="center">
  <img src="docs/screenshots/preview-main.png" width="100%" alt="Active sessions grouped by workspace with statistics on each card" />
</p>

### 2. Archived view and search highlighting

Search inside the Archived view to see highlighted matches, expand the Markdown preview, and use the green **Restore** button to bring a conversation back.

<p align="center">
  <img src="docs/screenshots/preview-archived.png" width="100%" alt="Archived view with search highlighting and Markdown preview" />
</p>

### 3. Feature cheat sheet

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

---

Workspace order follows the host when available, with unassigned sessions last. In a preview, use `F3` or `Shift+F3` to cycle through search matches and open folded messages. Use **Logs** to open the raw log folder.

Switch the preview to **Statistics** to see turns, tool calls, and recorded file changes. You can reveal files that still exist. Token counts come from the local Usage Monitor ledger when available. Sessions absent from the ledger use transcript counts when available. Statistics shows a warning if the ledger is incompatible or unreadable.

The Tags page shows counts by conversation status. Bulk actions skip unresolved local tag conflicts. Right-click selected text or a link to use the host's context menu.

## 🚀 Quick Start

### Option 1: Install scripts (recommended for most users)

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

Run the same script again to update to the latest version in your clone.

### Option 2: Manual copy (developers / offline)

Copy these files into `~/.gemini/config/plugins/archive-manager/` (`%USERPROFILE%\.gemini\config\plugins\archive-manager\` on Windows):

- `plugin.json`, `logo.svg`, `LICENSE`
- `README.md`, `README.en.md`, `README.zh-TW.md`, `README.ja.md`, `README.ko.md`, `CHANGELOG.md`
- `docs/screenshots/` (images used in the READMEs)
- `skills/`, `sidecars/`

Then enable **Session Manager (`archive-manager`)** under **Customizations → Plugins**. Open it from the side panel, or ask the agent to “Open Session Manager”.

### Installing with an AI assistant

If you use Antigravity Agent, Claude Code, Cursor, or another AI assistant, ask it to run:

```bash
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager

# 1. Run the install script for your OS (.\scripts\install.ps1 on Windows)
./scripts/install.sh

# 2. Check that the Sidecar runtime supports node:sqlite (should print "function")
node -e "import('node:sqlite').then(m => console.log(typeof m.DatabaseSync))"
```

Then remind the user to enable the plugin under **Customizations → Plugins**.

---

## 🆕 What's New in v2.4.1

- Seven presets filter conversations by last activity.
- Statistics distinguishes sessions absent from the Usage Monitor ledger from problems reading the ledger.
- Added a Korean interface, Markdown export labels, and documentation across five languages.
- Improved caching, snapshot sharing, and concurrent batch responsiveness, with in-place card updates and light/dark theme-aware scrollbars.

[See the full changelog](./CHANGELOG.md)

---

## ❓ FAQ

<details>
<summary><strong>The Session Manager entry does not appear in the left sidebar.</strong></summary>

The left-sidebar entry and archive badge rely on the Chrome DevTools Protocol (CDP). Start Antigravity with `--remote-debugging-port=0`. Without it, you can still open the panel from the Plugins menu or with a chat prompt.

</details>

<details>
<summary><strong>The panel does not open, or I see a <code>node:sqlite</code> error.</strong></summary>

The Sidecar starts with the `node` command, and that Node.js runtime must enable `node:sqlite` by default, for example Node.js 22.13+ (22.x LTS) or Node.js 24 LTS. Use the check command in “Installing with an AI assistant” above.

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
<summary><strong>📁 Project layout, tests, and hero rendering (click to expand)</strong></summary>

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
│   └── screenshots/                    # Hero images and UI screenshots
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
│       ├── sidebar_injector.mjs        # Optional left-sidebar entry (CDP)
│       └── index.html                  # Two-pane management panel
├── tools/
│   ├── benchmark-history.mjs           # 10k-chat history benchmark script
│   └── render-hero.mjs                 # Renders the light / dark README hero
└── test/                               # Local regression tests
```

#### Local regression tests

Requires Node.js 22.15+ on the 22.x LTS line or Node.js 24 LTS. Run from the repository root:

```sh
node --test
```

The tests use mock Antigravity services and temporary conversation data.

#### Re-rendering the hero images

After changing the panel UI, regenerate `docs/screenshots/hero-{light,dark}.png` with a local Chrome or Edge:

```sh
node tools/render-hero.mjs
# If no browser is found automatically:
node tools/render-hero.mjs --browser "/path/to/chrome"
```

</details>

---

## 📄 License

Licensed under the [MIT License](./LICENSE). Issues and pull requests are welcome on [GitHub](https://github.com/YukiKaguraA/agy-archive-manager).
