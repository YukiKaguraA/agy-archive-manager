# Changelog

本文件记录 **会话管理 (`archive-manager`)** 的版本变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

All notable changes to **Session Manager (`archive-manager`)** are documented here. Each release is listed in Simplified Chinese first, followed by English.

## [Unreleased]

## [2.6.1] - 2026-12-20

### 修复 / Fixed

- 改进 Antigravity 2.40 及以上版本的侧栏快捷入口。优先切回已打开的会话管理页签，也可识别内联插件行和概览入口，保留用户折叠的插件分组。
- 「日志目录」支持 Windows 上通过 Junction 迁移的 Antigravity 根目录。缺少日志和会话目录时，按顺序尝试定位数据库、旧版会话文件或注释文件。
- 统一预览消息右键菜单与更多操作菜单中「展开全部 / 全部折叠」的独立图标渲染，消除菜单项缩进偏差。
- The sidebar shortcut now recognizes existing panel tabs, inline plugin rows and Overview entries in Antigravity 2.40 and later. Collapsed plugin groups stay closed.
- The Logs command now supports a Windows junction at the Antigravity storage root. If the log and session folders are missing, the file manager selects the database, legacy session file or annotation file when available.
- Separated the expand/collapse icon from localized labels so preview message and overflow menus align cleanly across all five languages.

### 变更 / Changed

- 会话库按钮显示当前视图和数量，点击或悬停可切换六个视图。「仅分叉」移至排序菜单，可与任意排序方式组合。
- 预览顶行合并正文与统计切换、标题、导出和更多操作。回到顶部和底部移至阅读工具栏。右键消息可切换原文或折叠状态，右键会话卡片可直接管理、重命名或导出该会话。
- The Library button shows the current view and count. Click or hover to switch views. The sort menu combines any sort order with the forks-only filter.
- Preview tabs, title, export and more actions share one row. Jump to the top or bottom from the reading controls. Right-click a message to change formatting or collapse messages, or right-click a conversation to manage, rename or export it.

## [2.6.0] - 2026-12-17

### 新增 / Added

- 详情统计只读兼容 AGY-Context 与 Usage Monitor，自动选用有效步骤较多的账本并标明来源；仅有会话日志时，也可显示已有记录的上下文峰值与压缩次数，并支持一键复制 Markdown 统计摘要。
- 会话卡片与预览支持双向分叉导航，会话库新增「仅分叉」筛选、「体积最大」排序以及面板键盘快捷键（`/`、`j`/`k`、`↑`/`↓`、`1`/`2`、`Esc`）。
- 会话库支持按标题与备注、我的发言或助手回复检索，并支持按本地日期范围筛选；正文命中默认展示一条摘要，可按需展开至三条并点击直跳原文。
- 预览新增按提问轮次排列的响应式时间轴、提问目录、返回上次位置、按发言人过滤阅读，以及自动记忆并恢复上次阅读位置（可在设置中关闭或清除，不保存正文）。
- 支持为单条消息添加本地书签、名称与备注并在「收藏」中跨会话查找（不保存正文，归档保留、回收站隐藏、恢复重现）。
- 支持选取单条消息、整轮问答、指定发言人或跨会话书签合并导出为 Markdown（写入前预检并提示跳过项）；常规单条与批量导出可选附带助手活动摘要（默认关闭）。
- 存储体积体检支持在文件管理器中定位体积前十项的文件（含仍有文件的孤儿会话）；设置页新增预发布版（Pre-release）独立订阅开关（默认关闭，安装 RC 强制显式确认目标版本）。
- Statistics reads both AGY-Context and Usage Monitor ledgers read-only, labels the active source, selects the ledger with more valid steps, surfaces transcript-only peak context and compactions when recorded, and adds one-click Copy Markdown Summary.
- Added two-way fork navigation on cards and previews, a Forks only filter, sorting by disk usage, and panel keyboard shortcuts (`/`, `j`/`k`, `↑`/`↓`, `1`/`2`, `Esc`).
- Added scoped search (titles/notes/tags, your messages, or assistant replies), local calendar date range filters, and expandable body excerpts (up to 3 matches) that jump straight to the verified message.
- Added a responsive question timeline, question outline, return-to-position, speaker filter, and persistent reading progress (reopens at the last message and offset; stores no message text; toggleable and clearable in Settings).
- Added per-message local bookmarks with optional labels and notes searchable across conversations in Favorites (stores no message text; persists across archiving, hides in Trash, and returns on restore).
- Added verified Markdown excerpt export for selected messages, whole turns, one speaker, or combined cross-conversation bookmarks (with pre-save review of skipped items), plus opt-in assistant activity summaries in regular exports (off by default).
- Added file-manager reveal for the ten largest entries in Storage health (including orphaned chats with files on disk) and an opt-in Pre-release update channel in Settings (off by default; installing an RC always requires explicit confirmation of the target version).

## [2.5.1] - 2026-12-09

### 新增 / Added

- 适配 Antigravity v2.39+ 原生分叉。在预览的消息右键菜单打开原对话后可使用宿主的 Fork 功能。分叉会话显示来源徽章，原会话仍可见时可直接跳转。
- 详情统计按 Usage Monitor 的本地账本、模型单价与汇率缓存展示等效 API 花费、缓存节省、参考币种和分模型花费。
- 存储体检展示系统可用内存和 Obsidian Prism 离线冷归档状态。上下文提醒在自动避让模式下识别已启用的 Prism Ch24。
- Added Antigravity v2.39+ native fork navigation from the message menu and a badge that links to the original chat when it is still available.
- Added estimated API costs, cache savings, reference currency conversions, and per-model costs from the local Usage Monitor ledger and pricing data.
- Storage health now shows available system memory and the Obsidian Prism cold archive. Context reminders in automatic mode defer to an enabled Prism Ch24 guard.

### 变更 / Changed

- 历史节点交接分叉保持默认开启（与 v2.5.0 行为一致），并在设置页新增独立开关可随时关闭以仅使用原生分叉。独立原生分叉保留在会话库与 AI 历史检索中，旁路追问与嵌套子代理会话继续排除。
- 适配新版侧栏的插件入口，合并置顶区和工作区列表的重复项目。
- Message handoff forks remain enabled by default (matching v2.5.0), with a Settings toggle to disable them when using native Fork exclusively. Standalone native forks appear in the library and AI history search, while side questions and nested subagents remain excluded.
- Updated sidebar mounting for the redesigned Plugins section and deduplicated projects shown in both pinned and workspace groups.

## [2.5.0] - 2026-12-06

### 新增 / Added

- AI 可通过只读 `history` MCP 服务器的四个渐进式工具（`list_tags`、`search`、`get_brief`、`read_excerpt`）查找会话、查看简报并按需读取摘录。结果自动脱敏，回收站和子代理会话始终排除。
- 设置页新增 AI 历史检索开关，可一键关闭以还原零工具注入状态（MCP 返回空工具列表并通知宿主刷新），也可单独控制是否包含已归档会话。
- Added a read-only `history` MCP server with four progressive tools (`list_tags`, `search`, `get_brief`, `read_excerpt`) so agents can search chats, inspect briefs, and read bounded excerpts. Results are redacted, and Trash and subagent chats are always excluded.
- Added Settings controls for AI history search to disable tool injection completely (exposing an empty tool list and notifying the host) or exclude archived chats.

### 变更 / Changed

- 上下文超比例换窗提醒运行模式新增并默认设为“不提醒”（`off`），需要时可在设置页按需启用。
- Context-limit reminders now include and default to "Do not remind" (`off`), and can be enabled on demand in Settings.

### 修复 / Fixed

- 修复 `PreInvocation` 钩子输出 `systemMessage.metadata` 触发宿主反序列化异常的问题，改为直接通过 `systemMessage` 文本传递提醒。
- Fixed a host deserialization panic triggered by `systemMessage.metadata` in the `PreInvocation` hook by omitting `metadata` and delivering reminders directly through `systemMessage`.

## [2.4.3] - 2026-12-04

### 新增 / Added

- Markdown 导出可选凭据脱敏和 YAML Frontmatter。两个选项默认关闭。
- 会话库和标签页支持批量导出，每批生成独立目录和 `index.md` 索引。
- 在消息右键菜单中可从所选节点分叉续聊。交接简报截止于所选消息，默认保留原主线会话。
- 助手消息下方可展开查看工具调用、文件变更和脱敏后的命令摘要。
- Markdown exports can include credential redaction and YAML frontmatter. Both options are off by default.
- Export selected chats or a tag to a new folder with an `index.md` index.
- Fork a new chat from a selected message. The handoff stops at that message and keeps the original chat by default.
- Expand activity beneath an assistant message to see tool calls, changed files, and redacted command summaries.

## [2.4.2] - 2026-12-02

### 新增 / Added

- 在面板新建会话，或用可编辑的脱敏交接简报在原工作区、其他工作区开启新会话。
- 新建和续聊默认沿用当前模型，支持实时查看官方模型、设置默认选择和单次覆写。
- 设置页可按需体检会话库存储，查看主会话、回收站、子代理和孤儿数据的占用，以及语言服务器内存和体积排行。
- 上下文接近设定上限时提醒换窗，支持关闭、自动避让同类插件、调整阈值和提醒方式。
- Create chats in any official workspace or continue in a new chat with an editable, redacted handoff.
- Reuse the current model by default, choose from the live official model list, or override the selection for one chat.
- Run a read-only storage check on demand, with usage by chat category, language-server memory, and a top-ten list.
- Receive context reminders at configurable thresholds, with an option to defer to another guard or turn reminders off.

### 文档 / Docs

- 改版全部五语 README：将语言切换单独成行并与版本导航分开，补齐繁中 / 日 / 韩三版的居中 Hero 与徽章，并将「AI 助手代装」调至安装首推项、移除手动复制段落。
- 新增 `tools/lib/panel-harness.mjs`、`tools/render-demo.mjs`（零依赖 Chrome CDP + 纯 Node 封装亮色动画 `docs/screenshots/demo.webp`）及详情统计截图 `docs/screenshots/preview-stats.png`。
- 新增「与 Usage Monitor 联动」专项章节并向 `yuhuan-dev/antigravity-usage-monitor` 致谢，精简协议区并在五语 README 底部添加回到顶部锚点链接。
- Revamped all five READMEs: separated language switching into its own line, added centered hero/badges to `zh-TW`/`ja`/`ko`, promoted AI-assisted installation to Option 1, and removed manual copy instructions.
- Added `tools/lib/panel-harness.mjs`, `tools/render-demo.mjs` (zero-dependency Chrome CDP + pure-Node animated WebP `docs/screenshots/demo.webp`), and `docs/screenshots/preview-stats.png`.
- Added the Usage Monitor integration section with acknowledgments to `yuhuan-dev/antigravity-usage-monitor`, simplified the license section, and added `#readme-top` back-to-top links.

## [2.4.1] - 2026-12-01

### 新增 / Added

- 会话库可按最后活跃时间快速筛选今天、本周、上周、本月、上月、今年或更早的会话。
- 新增韩语界面、操作提示、左侧栏入口及 Markdown 导出文案，文档与安装脚本同步支持五种语言。
- Filter conversations by last activity from Today, This week, Last week, This month, Last month, This year, or Earlier.
- Added Korean for the interface, operation messages, sidebar entry, and Markdown exports. Documentation and install scripts now cover five languages.

### 变更 / Changed

- 详情统计区分 Usage Monitor 账本缺失、会话未收录、数据不兼容和文件无法读取。未收录的会话使用可用的日志计数，只有账本异常时才提示告警。
- 缓存会话元数据、偏好设置与工作区映射并复用只读索引连接；同一语言并发加载共用会话快照，预览仅在两份日志的步骤编号存在缺口时构建正文去重索引；保存 Markdown 到磁盘时只返回文件信息。
- 编辑备注、标签或收藏时就地局部更新会话卡片；普通批量归档与标签批处理支持最多四条并发并按输入顺序返回结果（闲置清理与回收站操作保持逐条执行）；窗口重新获焦按五秒间隔轻量同步并保留已有统计。
- 滚动条与原生表单控件适配 Antigravity 的亮色和暗色主题；后端识别带地区后缀的语言，统一五语的偏好设置提示。
- Statistics distinguishes a missing Usage Monitor ledger, unrecorded sessions, incompatible data, and unreadable files. Unrecorded sessions use available transcript counts, while warnings are reserved for ledger errors.
- Reuse cached session metadata, preferences, workspace mappings, and the read-only summary database connection; share concurrent snapshots in the same language, build duplicate-text indexes in previews only when full transcript steps are missing, and return file metadata only for disk Markdown exports.
- Update conversation cards in place after editing notes, tags, or favorites; process standard bulk archive and tag batches with up to four concurrent requests returning in input order (keeping idle cleanup and Trash operations serial); limit focus refreshes to once every five seconds while retaining cached statistics.
- Adapt scrollbars and native form controls to Antigravity's light and dark themes; recognize regional locale codes and standardize preferences messages across all five languages.

## [2.4.0] - 2026-11-28

### 新增 / Added

- 在「设置」自定义用户和助手的消息卡片名称，保存后同步用于会话预览与 Markdown 导出。留空采用当前语言的默认名称。
- 右键消息卡片可复制本条全文，或复制配对的用户提问与助手回复。折叠的消息也能复制全文。
- 回收站支持恢复原有归档状态及确认彻底删除。默认保留七天，可配置为 1–365 天。
- 详情统计显示轮次、工具调用和记录中的文件变更，支持定位仍在磁盘上的文件。Token 优先读取本机 Usage Monitor 账本，否则采用会话日志中的实际计数。
- 独立「标签」页支持新建、搜索、排序、跳转筛选、重命名、合并和移除标签。预览可选取已有标签。
- 预览用 `F3` / `Shift+F3` 循环跳转搜索命中并展开折叠消息，也可打开原始日志目录。
- 设置页集中管理界面语言、主题色、字号、导出目录和回收站保留期，含版本检查与更新模式。
- Customize user and assistant message card names in Settings. Saved names also apply to Markdown exports. Empty fields use the current language's defaults.
- Right-click a message card to copy its full text or the paired user prompt and assistant replies. Collapsed messages can be copied in full.
- Trash supports restoring the previous archive state and confirming permanent deletion. Retention defaults to seven days and can be set to 1–365 days.
- Statistics shows turns, tool calls, and recorded file changes. It can reveal files still on disk. Token counts come from the local Usage Monitor ledger when available, or from actual counts in the transcript.
- The dedicated Tags page supports creation, search, sorting, filtering, renaming, merging, and removal. Existing tags can be added from the preview.
- Use `F3` / `Shift+F3` in the preview to cycle through search matches and unfold matched messages. The preview can also open the raw log directory.
- Settings gathers language, accent color, font size, export folder, and trash retention controls, along with version checks and update modes.

### 变更 / Changed

- 顶栏分为「会话库」「标签」「设置」。会话库按工作区组织并分别分页，优先沿用宿主项目顺序，未归属会话放在最后。首次打开会展开最近更新的工作区。
- 合并搜索输入与匹配模式选择。会话卡片显示用户轮次、步数、文件数和存储占用。
- The top navigation has Library, Tags, and Settings. The library pages workspace groups separately, follows host workspace order when available, and puts unassigned conversations last. It opens the most recently updated group first.
- The search field includes the matching mode selector. Conversation cards show user turns, steps, file counts, and storage size.

### 修复 / Fixed

- 将同一会话的连续标签编辑排队处理。快捷添加与批量操作保护存在冲突的宿主标签，重命名全部失败时保留原目录并报告失败。
- 正文日志无法可靠合并且精简日志包含未匹配内容时，预览与 Markdown 导出标明记录差异。
- Serializes consecutive tag edits on the same conversation. Quick add and bulk operations preserve conflicting host tags. A fully failed rename keeps the original catalog and reports the failures.
- Preview and Markdown exports warn when transcript merging fails and the compact log contains unmatched content.

## [2.3.1] - 2026-11-27

### 变更 / Changed

- 将「活跃」移到首位并设为默认视图，显示所有未归档会话。
- Move Active to the first position and open it by default.

### 新增 / Added

- 新增繁體中文及日本語界面，覆盖操作提示、预览角色、左侧栏入口和 Markdown 导出字段。
- 新增繁體中文与日文 README，四份文档可互相切换。
- Add Traditional Chinese and Japanese for the panel, prompts, preview roles, sidebar entry, and Markdown export labels.
- Add Traditional Chinese and Japanese READMEs with links between all four editions.

## [2.3.0] - 2026-11-27

### 新增 / Added

- 会话列表按每页 50 条分页浏览，预览及 Markdown 导出改为按 ID 定向读取。
- 新增「多关键词」混合检索（纯 ASCII 词元走 FTS5，中文及含符号词流式扫库且支持多词高亮），支持原生分组与稳定项目标识筛选（重名项目分别列出）。
- 支持将旧版残留的本地标签与宿主原生标签对比并双向同步，写后读回核对；在已归档视图的批量模式新增跨页勾选「永久删除所选」，确认弹窗列出目标会话，执行后展示已删除、跳过及失败明细。
- Paginate the conversation list at 50 items per page and load previews/exports for a single ID without scanning all chats.
- Added **Keywords** hybrid search (FTS5 index narrowing for ASCII tokens + streamed chunk scan for CJK/symbol terms and multi-term highlighting), native group filtering, and stable project identity filtering.
- Added side-by-side legacy local tag vs. host tag reconciliation with readback verification, plus cross-page **Delete selected permanently** in the Archived batch bar with confirmation and per-item outcome reporting.

### 变更 / Changed

- 没有原生分组时自动隐藏顶部分组筛选器；当前选中的项目/分组/标签在刷新后消失时保留临时选项，防止界面显示错乱。
- Automatically hide the native group filter when no groups exist, and retain fallback options if an active project, group, or tag filter disappears on refresh.

### 修复 / Fixed

- 修复 Windows 环境下 Sidecar 占用目录锁导致 `scripts/install.ps1` 更新失败的问题，改为原地同步文件并保留数据。
- 修复 `groupId` 回退链遇到空字符串提前短路的问题，以及 `tools/render-hero.mjs` 文件头的 UTF-8 BOM 语法错误。
- Fixed `scripts/install.ps1` updates failing on Windows when running sidecars lock directories, switching to in-place directory sync.
- Fixed empty-string `groupId` fallback short-circuiting in `server.mjs` and removed the UTF-8 BOM from `tools/render-hero.mjs`.

### 文档 / Docs

- 重写中英文 README：居中 Hero、徽章墙、亮 / 暗双主题主图、功能速查表与 FAQ；新增 `tools/render-hero.mjs` 与 v2.3.0 基准测试报告。
- Rewrote both READMEs with a centered hero, badges, light/dark hero screenshots, a feature cheat sheet, and an FAQ; added `tools/render-hero.mjs` and the v2.3.0 benchmark report.

## [2.2.0] - 2026-11-27

### 新增 / Added

- 面板顶部可切换 **简体中文 / English**。首次打开时根据面板浏览器的语言选择，手动切换后由插件记住所选语言。
- 面板操作、确认与失败提示、Markdown 导出的固定字段随所选语言显示；左栏快捷入口同步按当前语言精简展示，消息时间戳按本地时区显示。会话正文、标题、标签和备注保留原文。
- Use the **简体中文 / English** menu at the top of the panel to change languages. The browser language decides the initial language, and the plugin remembers your choice.
- The selected language applies to panel controls, confirmations, errors, concise left-sidebar labels, and labels in Markdown exports. Timestamps follow your local timezone. Conversation text, titles, tags, and notes stay in their original language.

### 变更 / Changed

- 通用适配主流 Antigravity 宿主主题与美化插件：主色、表面层次、字体与深色代码块 / Toast 优先跟随宿主语义变量，并加固自定义浮岛布局下的左侧栏唤起稳定性。
- Universal host theme and UI pack compatibility: accent, surfaces, fonts, and dark-safe code blocks and toasts follow host semantic variables. Left-sidebar entry matching is hardened for custom layouts.

## [2.1.1] - 2026-11-26

### 修复 / Fixed

- 修复快速切换会话或筛选条件时，较晚返回的旧请求覆盖当前预览或列表的问题。
- 无法确认会话已停止时，阻止永久删除。标签和备注采用原子保存，读取异常时保留原文件。
- 仅在发现可用的调试页面后读取左栏归档计数。归档状态变更后刷新角标。
- When conversations or filters change quickly, older responses no longer overwrite the current preview or list.
- Permanent deletion requires an explicit idle state. Tags and notes are saved atomically, and unreadable metadata files are preserved.
- The optional sidebar only reads the archive count after finding a usable debugging page. Archive changes refresh the badge.

### 变更 / Changed

- 批量归档与恢复支持撤回已成功变更的会话。部分操作失败时，面板会显示处理结果。
- 批量归档闲置会话时，后端按当前会话状态重新判断资格，跳过已归档、已收藏、已置顶、正在运行或尚未达到闲置天数的会话。
- Markdown 导出记录内容来源，并在适用时标注警告。每次导出生成独立文件。
- Undo is available for successful changes in a batch. The panel reports partial failures.
- Before archiving stale conversations in bulk, the backend rechecks their current state and skips conversations that are archived, starred, pinned, running, or below the selected inactivity threshold.
- Markdown exports record the content source and include warnings where appropriate. Each export creates a separate file.

### 测试 / Tests

- 新增本地回归测试套件（`node --test`），使用模拟的 Antigravity 服务与临时会话数据。
- Added a local regression test suite (`node --test`) with mock Antigravity services and temporary conversation data.

## [2.1.0] - 2026-11-26

### 新增 / Added

- 首个公开版本：五大视图浏览、全文检索、免恢复预览、原地归档与恢复、置顶 / 星标 / 重命名 / 删除、标签与备注、Markdown 导出，以及可选的左侧栏快捷入口。
- First public release: five-tab browsing, full-text search, preview without restoring, in-place archive and restore, pin / star / rename / delete, tags and notes, Markdown export, and an optional left-sidebar quick entry.

[Unreleased]: https://github.com/YukiKaguraA/agy-archive-manager/compare/v2.6.1...HEAD
[2.6.1]: https://github.com/YukiKaguraA/agy-archive-manager/compare/v2.6.0...v2.6.1
[2.6.0]: https://github.com/YukiKaguraA/agy-archive-manager/compare/v2.5.1...v2.6.0
[2.5.1]: https://github.com/YukiKaguraA/agy-archive-manager/compare/v2.5.0...v2.5.1
[2.5.0]: https://github.com/YukiKaguraA/agy-archive-manager/compare/v2.4.3...v2.5.0
[2.4.3]: https://github.com/YukiKaguraA/agy-archive-manager/compare/v2.4.2...v2.4.3
[2.4.2]: https://github.com/YukiKaguraA/agy-archive-manager/compare/v2.4.1...v2.4.2
[2.4.1]: https://github.com/YukiKaguraA/agy-archive-manager/compare/v2.4.0...v2.4.1
[2.4.0]: https://github.com/YukiKaguraA/agy-archive-manager/compare/v2.3.1...v2.4.0
[2.3.1]: https://github.com/YukiKaguraA/agy-archive-manager/compare/v2.3.0...v2.3.1
[2.3.0]: https://github.com/YukiKaguraA/agy-archive-manager/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/YukiKaguraA/agy-archive-manager/commit/35361be
[2.1.1]: https://github.com/YukiKaguraA/agy-archive-manager/commit/552f8cc
[2.1.0]: https://github.com/YukiKaguraA/agy-archive-manager/commit/a31e68d
