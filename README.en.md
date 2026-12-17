<a id="readme-top"></a>

<div align="center">

<img src="logo.svg" width="96" height="96" alt="Session Manager Logo" />

# Session Manager · 会话管理

**Archive, search, preview, and export your Google Antigravity conversations**

Workspace browsing · Full-text search · Preview without restoring · Handoff & forking · Read-only AI history MCP · Trash · Batch Markdown export · Five interface languages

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

- **Workspace browsing**: Library contains Active, Archived, Starred, All, Idle, and Trash. Active opens first and expands the most recently updated workspace, loading up to 50 sessions per page.
- **Combined search field**: Switch between Exact text and Keywords, scope results to All, Titles & notes, Your messages, or Assistant replies, and filter by activity presets or local calendar date ranges—with expandable body excerpts that jump straight to the matching message.
- **Deep reading without restoring**: Preview past conversations directly with a responsive question timeline, question outline, return-to-position, speaker filter, and persistent reading progress; expand assistant replies to inspect tool calls, changed files, and redacted commands.
- **Message bookmarks & excerpt export**: Save local per-message bookmarks with labels and notes searchable across chats in Favorites (stores no message text), and export selected messages, whole turns, one speaker, or combined cross-conversation bookmarks to Markdown with pre-save verification.
- **New chats, handoff, and fork lineage**: Start chats in any workspace or continue with an editable, redacted handoff brief; open Antigravity v2.39+ native forks, jump bidirectionally across parent and child forks, filter by **Forks only**, or sort by **Largest size**.
- **Read-only AI history search (MCP)**: Built-in zero-dependency local `history` stdio MCP server exposing four progressive tools (`list_tags`, `search`, `get_brief`, `read_excerpt`) with automatic redaction; disable it in one click from Settings to restore zero tool injection.
- **Statistics and storage check**: Cards show turns, steps, files, and size; the Statistics tab reads both AGY-Context and Usage Monitor ledgers read-only and copies Markdown summaries in one click; Settings runs an on-demand read-only storage check with file-manager reveal for top-ten entries.
- **Trash and undo**: Moving a session to Trash archives it first and preserves its previous archive state on restore (7-day default retention, configurable 1–365 days). Batch archive/restore and idle cleanup support undo.
- **Stay organized**: Pin 📌, star ★, keep notes, and rename inline. The Tags page supports creation, filtering, renaming, merging, removal, and per-tag batch export.
- **Batch Markdown export & Obsidian support**: Export single chats, verified excerpts, batch selections, or tags into a dedicated folder with `index.md`, with optional credential redaction, YAML frontmatter, and assistant activity summaries (all off by default).
- **Appearance, shortcuts, and safety**: Five interface languages, panel keyboard shortcuts, opt-in Pre-release updates, accent/font/role-name customization, and context-limit reminders (off by default); running chats cannot be deleted, SQLite is opened read-only, and local data is saved atomically.

---

## 🖼️ Screenshots

### 1. 🎬 Quick Tour

Workspaces and assistant activity summary, search highlights, `F3` match jump, Statistics, redacted handoff dialog, archive & undo, Tags, AI history MCP & reminder settings, and live language switching:

<p align="center">
  <img src="docs/screenshots/demo.webp" width="100%" alt="Animated walkthrough of search, F3 jump, statistics, redacted handoff dialog, archive undo, MCP and reminder settings, and language switching" />
</p>

### 2. Workspace list, preview, and assistant activity summary

Use `+ New` in the top bar or `↪ Transfer / Continue` in the preview toolbar. Long replies collapse automatically, and assistant messages include an expandable summary of tool calls, changed files, and redacted commands.

<p align="center">
  <img src="docs/screenshots/preview-main.png" width="100%" alt="Active sessions grouped by workspace with card statistics and an expanded assistant activity summary" />
</p>

### 3. Archived view and search highlighting

Search inside the Archived view to see highlighted matches, expand the Markdown preview, and use the green **Restore** button to bring a conversation back.

<p align="center">
  <img src="docs/screenshots/preview-archived.png" width="100%" alt="Archived view with search highlighting and Markdown preview" />
</p>

### 4. Settings: Context-limit reminders & AI history search (MCP)

Context-limit reminders are off by default (`Do not remind`), and read-only AI history search can be toggled off in one click to restore zero tool injection.

<p align="center">
  <img src="docs/screenshots/preview-settings.png" width="100%" alt="Settings cards for Context-limit reminders and AI history search (MCP tools)" />
</p>

### 5. Feature cheat sheet

Use the top navigation to switch between Library, Tags, and Settings, or click `+ New` on the right.

| Task | Action | Where |
| :--- | :--- | :--- |
| Find an old conversation | Exact text or Keywords search scoped to All, Titles & notes, Your messages, or Assistant replies; expand up to 3 body excerpts to jump directly to the matching message | Top of the panel, result cards |
| Filter by activity or date | Choose Today, This week, Last week, This month, Last month, This year, Earlier, or a custom local calendar date range | All time dropdown |
| Create or continue in a new chat | Start a chat in any workspace, or generate an editable redacted handoff in the same/another workspace with model and inheritance options | Top bar `+ New`, preview toolbar `↪ Transfer / Continue` |
| Fork from a message | On Antigravity v2.39+, choose **Fork in Antigravity** to jump straight to the native Fork / Git Worktree controls. **Message handoff forks** stay enabled by default (matching v2.5.0, and can be toggled off in Settings) for cross-workspace or archived-chat handoff forks. | Messages context menu and Settings |
| Browse fork lineage | Open the original chat or its derived forks. Use **Forks only** to filter the library or **Largest size** to sort by disk usage | Cards, preview header, filters |
| Inspect assistant activity | Expand the collapsed tool/file summary beneath an assistant reply to view tool calls, changed files, and redacted commands | Messages |
| Archive / restore | Amber **Archive** / green **Restore**, with undo | Cards, preview toolbar |
| Work in bulk | Select chats to archive, restore, or batch-export Markdown; archived chats can also be moved to Trash | **Batch** button |
| Restore or delete permanently | Select one or more conversations in Trash. Permanent deletion requires confirmation | Trash |
| Clean up idle conversations | Archive conversations idle for 3 / 7 / 14 / 30 days | Idle view |
| Read long conversations & timeline | Fold/expand messages, navigate via the responsive question timeline, question outline, return-to-position, and speaker filter, and automatically resume reading where you left off (toggleable/clearable in Settings); use `F3` / `Shift+F3` for search hits | Messages, right timeline, Settings |
| Message bookmarks & Favorites | Save per-message local bookmarks with labels and notes (no message text stored) and jump across chats from Favorites; persists across archiving and hides in Trash | Message cards, Favorites |
| Use panel shortcuts | `/` focuses search, `↑` / `↓` or `j` / `k` moves through chats, `1` / `2` switches between Messages and Statistics, and `Esc` dismisses the current panel action | Library |
| Copy a message or turn | Right-click a card and choose **Copy message text** or **Copy full turn**. Collapsed messages are copied in full | Messages |
| View or copy statistics | Inspect turns, tool calls, file changes, and available token/cost counts, or copy a Markdown summary | Statistics |
| Manage tags | Create, search, filter by, rename, merge, remove, or batch-export by tag. Add existing tags in the preview | Tags or preview |
| Export, excerpts & batch export | Save `.md`, export verified excerpts (selected messages, whole turns, one speaker, or cross-conversation bookmarks), or batch-export with `index.md`; enable redaction, frontmatter, or activity summaries in Settings | Preview toolbar, Favorites, Batch bar, Tags, Settings |
| Subscribe to Pre-releases | Off by default (tracks stable releases only); opt in to check RCs separately—installing an RC always requires explicit confirmation of the target version | Settings → Plugin updates |
| Let AI search history | Ask Antigravity directly to recall past chats via the local read-only `history` MCP server; toggle off anytime | Chat, Settings → AI history search |
| Context-limit reminders | Off by default (`Do not remind`); switch to defer to competing guards or stay on, and tune thresholds/delivery | Settings → Context-limit reminders |
| Check storage health | Scan disk and memory usage. Open logs or locate files for top-ten entries, including orphaned conversations with files still on disk | Settings → Conversation storage check |
| Customize role names | Set user and assistant labels for the cards and Markdown exports. Leave either field blank to use the current language's default | Settings → Message Card Role Names |
| Open the panel | Left-sidebar entry (CDP) / Plugins menu / chat prompt | Several places |

Workspace order follows the host when available, with unassigned sessions last. In a preview, use `F3` or `Shift+F3` to cycle through search matches and open folded messages. Use **Logs** to open the raw log folder.

The Tags page shows counts by conversation status. Bulk actions skip unresolved local tag conflicts. Right-click selected text or a link to use the host's context menu.

---

## 🔗 Works with Usage Monitor & AGY-Context

The **Statistics** tab can read local usage ledgers from [**Usage & Speed Monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor) or [**AGY-Context (antigravity-context-viewer)**](https://github.com/elviscjn-cjn/antigravity-context-viewer) with no setup. When both have records for a chat, it uses the ledger with more valid steps and prefers Usage Monitor on ties. With a valid AGY-Context index, it reads only the byte ranges for that chat.

| Metric | Transcript only | With a local ledger |
| :--- | :---: | :---: |
| Turns, tool calls, recorded file changes | ✅ | ✅ |
| Input / cache-read / output tokens, cache hit rate, model breakdown | ✅ From transcript (when present) | ✅ From local read-only ledger |
| Thinking vs. response token breakdown | — | ✅ |
| Mean tokens/s, mean TTFT | — | ✅ When recorded |
| Peak context and compaction count | ✅ When recorded in the transcript | ✅ Peak from the ledger, compactions can be filled in from the transcript |
| Estimated API cost, cache savings, and reference currency | — | ✅ Where costs or prices are available. Currency conversion uses locally cached rates |

<p align="center">
  <img src="docs/screenshots/preview-stats.png" width="100%" alt="Statistics tab showing Usage Monitor ledger token and model breakdown" />
</p>

- The source badge identifies `Usage Monitor`, `AGY-Context`, or `Conversation log`, and distinguishes unrecorded sessions from ledger errors.
- Estimated API costs cover usage with known prices, and currency conversions use locally cached exchange rates. Billing and subscription quotas follow your provider.
- If neither ledger has a usable record, the panel falls back to available transcript counts. Both integrations are read-only.

> Acknowledgements: Special thanks to [**yuhuan-dev/antigravity-usage-monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor) for maintaining a clean, reliable local usage ledger so Session Manager can display richer per-session token and speed telemetry non-invasively.

---

## 🤝 Works with Obsidian Prism (Zero Conflict)

Session Manager coexists cleanly with [**Obsidian Prism**](https://github.com/RMvdesi/obsidian-prism) with clear boundaries and zero conflicts:

- **Automatic context-guard deferral**: When Context-limit reminders are set to **Auto-defer (`auto`)**, Session Manager detects an enabled Obsidian Prism `Ch24 contextGuard` and yields automatically so you never get duplicate notices.
- **No duplicate storage banners**: Session Manager keeps its storage check strictly on-demand and **read-only** inside Settings—showing available system memory and read-only status for Prism's `conversations_archive/` cold archive (batch count, size, and active lock)—without injecting a second host warning banner or writing to Prism's files.
- **Recommended pairing**: If you want proactive **memory and conversation-storage health guarding** (cross-platform OS / language-server memory monitoring, tiered idle warnings, and offline cold archival), [**Obsidian Prism**](https://github.com/RMvdesi/obsidian-prism) is a great companion alongside Session Manager's browsing, search, tagging, and on-demand inspection.

---

## 🚀 Quick Start

### Option 1: Install via AGY Market (Recommended)

Search for `archive-manager` (**Session Manager**) in the [**AGY Market**](https://github.com/azwosile/agy-market) sidebar for one-click installation, or run:

```bash
npx --yes github:azwosile/agy-market add https://github.com/YukiKaguraA/agy-archive-manager
```

After installation, enable **Session Manager (`archive-manager`)** under **Customizations → Plugins**. You can also check and apply updates directly from the AGY Market sidebar.

### Option 2: Install with an AI assistant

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

### Option 3: Install scripts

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

## 🔒 Permissions & Security (Hooks & Local Stdio MCP)

This plugin has **zero third-party npm runtime dependencies** (no `package.json`, pure built-in Node.js modules), defines no remote MCP endpoints, and never uploads conversation data:

| Component | Default State | Outbound Network | How to Disable |
| :--- | :--- | :---: | :--- |
| **Sidecar Panel** | Opens on demand when enabled | Optional GitHub Release check only | Disable plugin |
| **Lifecycle Hooks** | **Off (`off`)** | None | Keep or set to **Do not remind** in Settings |
| **Local Stdio MCP (`history`)** | On (4 read-only tools) | None | One-click toggle in Settings (zero injection) |

- **Sidecar Panel** (`sidecars/archive_manager/sidecar.json`, `server.mjs`): Calls local `ConversationService` only on explicit user actions; SQLite is opened read-only; notes and preferences are saved atomically inside the plugin data directory.
- **Lifecycle Hooks** (`hooks.json`, `hooks/hook-pre-invocation.mjs`, `hooks/hook-stop.mjs`): Disabled by default (`contextGuardMode: "off"`), exiting immediately with `{}`. Reads only the current transcript tail (`O_RDONLY | O_NOFOLLOW` to refuse symlinks) and stores at most 50 dedupe entries in the plugin data directory via recoverable directory locks and atomic writes—never modifying chats or workspace files. `hooks/run-hook.mjs` bounds `stdin` to `1 MiB` and `1200ms` (`5s` host timeout) and always **fails open** with `{}` so it never blocks a turn.
- **Local Stdio MCP (`history`)** (`mcp_config.json`, `history-mcp.mjs`, `history-query.mjs`): Runs strictly over local stdio with zero remote endpoints. All four tools (`list_tags`, `search`, `get_brief`, `read_excerpt`) declare `readOnlyHint: true`, `destructiveHint: false`, and `openWorldHint: false`, with no write/archive/delete actions. SQLite closes immediately after each query, all returned fields pass through credential redaction, Trash (including pending states) and subagents are hard-excluded, malformed preferences **fail closed**, and turning the master toggle off in Settings immediately returns an empty `tools/list`, notifies the host, rejects all `tools/call` calls, and instructs the agent via `SKILL.md` not to bypass via shell commands.

---

## 🆕 What's New in v2.6.0

- **Dual read-only ledger support (`AGY-Context` & `Usage Monitor`)**: The Statistics tab reads both local ledgers automatically, picks the source with more valid steps, labels the active source, surfaces transcript-only peak context and compactions when present, and adds one-click Copy Markdown Summary.
- **Scoped search, two-way fork lineage & keyboard shortcuts**: Scope search to titles/notes/tags, your messages, or assistant replies, filter by local date ranges, and expand up to 3 jumpable body excerpts; navigate bidirectionally between parent and child forks, filter by **Forks only**, sort by **Largest size**, and navigate the library with `/`, `j`/`k`, `1`/`2`, and `Esc`.
- **Responsive question timeline, reading memory & message bookmarks**: Navigate long chats with a right-side question timeline, question outline, return-to-position, speaker filter, and persistent reading anchors (stores no message text; toggleable and clearable in Settings); bookmark individual messages with labels and notes and jump across conversations from Favorites.
- **Verified excerpt export, Storage Top-10 reveal & Pre-release channel**: Export selected messages, whole turns, one speaker, or combined cross-conversation bookmarks to Markdown with pre-save verification of skipped items, plus opt-in assistant activity summaries in regular exports; locate files for top-ten entries in Storage health; and opt into a separate Pre-release update channel in Settings (off by default, explicit confirmation required).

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

Exports go to `~/Documents/Antigravity-Exports` by default. Choose a folder or enter an absolute path in Settings, where you can also opt in to credential redaction and YAML frontmatter (Obsidian compatible; both off by default). Single exports create one file per export, while batch exports create a dedicated folder with `index.md`, and the panel can reveal them. Tags are written through the host service and read back to verify; notes and legacy tag overrides live in the Sidecar data directory. Antigravity 2.35.2 can ignore a request to clear the last tag, in which case the panel warns and retains the local record.

</details>

<details>
<summary><strong>Why don't I see context-limit reminders? How do I enable them or coexist with another guard?</strong></summary>

Starting in `v2.5.0`, context-limit reminders default to **Do not remind (`off`)** so they stay quiet unless requested. Open **Settings → Context-limit reminders** and switch Mode to **Auto-defer to competing guards (`auto`)** or **Always on (`on`)**:

- **Auto-defer**: Reads enabled plugin configs locally and automatically yields if another competing context-guard hook is active, preventing duplicate notices.
- **Thresholds & delivery**: Customize warning (`50%–95%`, default `75%`), critical (`60%–98%`, default `90%`), comfort cap (default `400,000` tokens, or choose model window limit), and delivery mode (Banner only / Banner + critical AI reminder / AI only).
- Reminders read measured tokens from the current transcript tail via local hooks, deliver directly through `systemMessage` with a quick link to open Session Manager, and send a one-time relief notice after context compaction.

</details>

<details>
<summary><strong>How does read-only AI history search work? How do I turn it off or refresh tools?</strong></summary>

When enabled, simply ask Antigravity to find or recall a past conversation. The agent calls the local `history` MCP server progressively (`list_tags` → `search` → `get_brief` → `read_excerpt`, capped at 4,000 chars by default) so old threads do not flood your current context window.

- **Turn off or narrow scope anytime**: Under **Settings → AI history search (MCP tools)**, disabling the master toggle immediately exposes an empty tool list (`[]`, zero tool injection), rejects all `tools/call` calls, and instructs the agent via `SKILL.md` not to fall back to shell scanning—restoring `v2.4.3` behavior. You can also exclude archived chats independently; Trash and subagent chats are always excluded.
- **If the current chat still shows the old tool list**: Toggling sends `notifications/tools/list_changed` immediately, but an already-open conversation may keep a cached tool list—**start a new conversation** to pick up the change (or restart Antigravity once after a fresh install if the MCP server has not launched yet).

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
<summary><strong>📁 Project layout and tests (click to expand)</strong></summary>

#### Project layout

```text
agy-archive-manager/
├── plugin.json                         # Plugin manifest and metadata
├── agy-market.json                     # AGY Market companion metadata
├── hooks.json                          # Lifecycle hooks manifest (context reminders, off by default)
├── mcp_config.json                     # Local read-only history Stdio MCP configuration
├── logo.svg                            # Plugin icon
├── README*.md                          # Documentation in five languages
├── CHANGELOG.md                        # Release notes
├── LICENSE                             # MIT License
├── docs/
│   ├── benchmark-v2.3.0.md             # v2.3.0 benchmark report
│   └── screenshots/                    # Hero images, animated tour, and UI screenshots
├── hooks/
│   ├── run-hook.mjs                    # Bounded stdin reader and fail-open hook wrapper
│   ├── hook-pre-invocation.mjs         # PreInvocation context-limit reminder entry
│   └── hook-stop.mjs                   # Stop usage sampling and compaction relief entry
├── scripts/
│   ├── install.ps1                     # Windows install / update script
│   └── install.sh                      # macOS / Linux install / update script
├── skills/
│   └── archive-manager/
│       └── SKILL.md                    # Chat skill and progressive history-search instructions
├── sidecars/
│   └── archive_manager/
│       ├── sidecar.json                # Sidecar process and panel entry
│       ├── server.mjs                  # Local HTTP + ConversationService backend
│       ├── server-locale.mjs           # Five-locale backend messages and export labels
│       ├── search.mjs                  # Search orchestration and cancellation
│       ├── search-worker.mjs           # FTS5 / streamed full-text worker
│       ├── message-locator.mjs         # Unique message locators and FTS excerpt resolver
│       ├── bookmarks.mjs               # Per-message local bookmark validation and storage
│       ├── reading-positions.mjs       # Persistent reading anchors with revision checks
│       ├── conversation-stats.mjs      # Card-level stats (turns, files, size)
│       ├── agy-context-ledger.mjs      # Read-only AGY-Context ledger and index reader
│       ├── session-detail-stats.mjs    # Detail statistics and Usage Monitor / AGY-Context reader
│       ├── session-handoff.mjs         # Redacted handoff brief and turn-fork builder
│       ├── handoff-locale.mjs          # Five-locale handoff prompt templates
│       ├── transcript-tail.mjs         # Bounded streamed transcript prefix/tail reader
│       ├── markdown-export.mjs         # Markdown export, redaction, frontmatter, and activity summaries
│       ├── selection-export.mjs        # Verified excerpt and cross-conversation bookmark export
│       ├── models-service.mjs          # Live official model list and default resolution
│       ├── context-guard.mjs           # Context-limit reminder and competing-guard deferral
│       ├── history-query.mjs           # Strictly read-only progressive history query engine
│       ├── history-mcp.mjs             # Zero-dependency local Stdio MCP server
│       ├── storage-health.mjs          # On-demand read-only storage health check
│       ├── plugin-updater.mjs          # Version checks and integrity-verified self-updater
│       ├── sidebar_injector.mjs        # Optional left-sidebar entry (CDP)
│       └── index.html                  # Single-file two-pane management panel
├── tools/
│   └── benchmark-history.mjs           # 10k-chat history benchmark script
└── test/                               # Local regression tests
```

#### Local regression tests

Requires Node.js 22.15+ on the 22.x LTS line or Node.js 24 LTS. Run from the repository root:

```sh
node --test
```

The tests use mock Antigravity services and temporary conversation data.

</details>

---

## 📄 License

Licensed under the [MIT License](./LICENSE).

<p align="right"><a href="#readme-top">⬆ Back to top</a></p>
