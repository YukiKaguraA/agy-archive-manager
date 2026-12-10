<a id="readme-top"></a>

<div align="center">

<img src="logo.svg" width="96" height="96" alt="会话管理 Logo" />

# 会话管理 · Session Manager

**为 Google Antigravity 打造的会话归档 / 检索 / 预览 / 导出面板**

工作区浏览 · 全文检索 · 免恢复预览 · 换窗续聊与节点分叉 · AI 只读历史 MCP · 回收站 · Markdown 批量导出 · 五种界面语言

🌐 **简体中文** · [English](./README.en.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md)

[**📝 更新日志**](./CHANGELOG.md) · [**📦 版本发布**](https://github.com/YukiKaguraA/agy-archive-manager/releases) · [**🐛 问题反馈**](https://github.com/YukiKaguraA/agy-archive-manager/issues)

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
  <img src="docs/screenshots/hero-light.png" width="100%" alt="会话管理面板预览" />
</picture>

</div>

> **非官方社区项目声明 (Non-Affiliation Disclaimer)**
>
> 本项目为独立的开源社区插件，与 Google LLC 无任何隶属、赞助或官方背书关系；文中提及的 “Antigravity” 与 “Google” 仅用于说明兼容性。

---

## ✨ 亮点

- **工作区列表**：会话库包含活跃、已归档、收藏、全部、闲置、回收站。默认进入活跃视图并展开最近更新的工作区。每个工作区每次加载最多 50 条。
- **组合搜索框**：输入文字后可从右侧切换原文片段或多关键词。支持按活跃时间、原生分组和标签筛选，命中处高亮。
- **不恢复也能看**：直接预览历史对话，超长消息自动折叠，排版视图与原文视图一键切换；助手消息下方可展开工具调用、改动文件与脱敏命令活动摘要。
- **新建、换窗续聊与节点分叉**：在面板新建会话，或编辑脱敏简报后在原工作区或其他工作区续聊。消息右键菜单可打开 Antigravity v2.39+ 的原生分叉入口，分叉会话显示「分叉自」来源徽章。
- **AI 自助只读查历史（MCP）**：内置零依赖本地 `history` Stdio MCP 服务器，提供 `list_tags` / `search` / `get_brief` / `read_excerpt` 渐进式只读检索并自动脱敏，可在设置页一键关闭还原零注入状态。
- **会话统计与存储体检**：卡片显示用户轮次、步数、文件数和占用大小；「详情统计」可查看工具调用、文件改动与 Token 计数；设置页支持只读体检存储占用、语言服务器内存与体积 Top 10。
- **回收站与撤回**：删除时先归档，支持恢复到原先归档状态，默认保留七天（可调 1–365 天）；批量归档 / 恢复与闲置清理均可撤回。
- **会话整理与标签**：置顶 📌、星标 ★、备注及原地重命名。独立「标签」页支持新建、筛选、重命名、合并、移除及按标签批量导出。
- **Markdown 批量导出与 Obsidian 适配**：支持单条、多选或按标签导出（独立目录 + `index.md`），设置页可选自动脱敏密钥/Token 与附带 YAML Frontmatter（默认关闭）。
- **外观、可选提醒与安全兜底**：支持五种界面语言、自定义配色/字号/角色名称与默认关闭的上下文换窗提醒；运行中会话禁止删除，SQLite 只读打开，本地备注原子保存。

---

## 🖼️ 界面预览

### 1. 🎬 功能演示

一次走完工作区与助手活动摘要、检索高亮、`F3` 跳转、详情统计、脱敏交接续聊弹窗、归档撤回、标签管理、AI 历史 MCP 与提醒设置及语言切换：

<p align="center">
  <img src="docs/screenshots/demo.webp" width="100%" alt="搜索高亮、F3 跳转、详情统计、脱敏交接续聊、归档撤回、MCP 与提醒设置及语言切换的操作演示" />
</p>

### 2. 工作区列表、会话预览与助手活动摘要

活跃视图下支持顶栏 `+ 新建` 与预览栏 `↪ 转移 / 续聊`；超长消息自动折叠，助手回复下方可按需展开工具调用、改动文件与脱敏命令摘要。

<p align="center">
  <img src="docs/screenshots/preview-main.png" width="100%" alt="活跃会话按工作区折叠列表、会话卡片统计及展开的助手活动摘要" />
</p>

### 3. 已归档视图与全文检索高亮

在已归档视图中检索，命中词高亮显示；Markdown 预览可展开阅读，绿色「恢复」一键放回活跃视图。

<p align="center">
  <img src="docs/screenshots/preview-archived.png" width="100%" alt="已归档视图、全文检索高亮与 Markdown 预览" />
</p>

### 4. 设置页：上下文换窗提醒与 AI 历史检索（MCP）

上下文换窗提醒默认关闭（`不提醒`），AI 只读历史检索可在设置页一键关闭还原零注入状态，所有可控边界一目了然。

<p align="center">
  <img src="docs/screenshots/preview-settings.png" width="100%" alt="设置页中的上下文超比例换窗提醒与 AI 历史检索（MCP 工具注入）控制卡片" />
</p>

### 5. 功能速查表

顶栏分为「会话库」「标签」「设置」，右侧提供全局 `+ 新建` 入口。

| 场景 | 操作 | 入口 |
| :--- | :--- | :--- |
| 找旧会话 | 原文片段 / 多关键词检索，配合工作区折叠、分组 / 标签筛选与排序 | 面板顶部 |
| 按活跃时间筛选 | 按最后活跃时间选择今天、本周、上周、本月、上月、今年或更早。本周从周一开始 | 「全部时间」下拉框 |
| 新建或换窗续聊 | 在指定工作区新建会话，或生成可编辑的脱敏交接简报在原/跨工作区续聊，可选模型与继承项 | 顶栏「+ 新建」、预览栏「↪ 转移 / 续聊」 |
| 从消息节点分叉 | 在 Antigravity v2.39+，右键选择「在原生对话中分叉」可直达原对话使用原生 Fork（支持 Git Worktree）；「从此消息交接分叉」默认保持开启（与上版一致，可在设置中按需关闭），便于跨工作区或直接从已归档会话节点开新对话 | 「会话正文」右键菜单、设置 |
| 浏览分叉谱系 | 用「分叉自」或「衍生分叉」在父会话与子分叉间跳转。可用「仅分叉」筛选谱系会话，或选「体积最大」按磁盘占用排序 | 会话卡片、预览标题、筛选栏 |
| 查看助手执行活动 | 展开助手消息下方默认折叠的「🔧 工具 / 改动文件」摘要条，查看工具调用、改动文件与脱敏命令 | 「会话正文」 |
| 归档 / 恢复 | 琥珀色「归档」/ 绿色「恢复」，可撤回 | 会话卡片、预览工具栏 |
| 批量处理 | 多选后批量归档、恢复或批量导出 Markdown；在已归档视图可将所选会话移入回收站 | 「批量」按钮 |
| 恢复或彻底删除 | 在回收站选择单条或多条会话，彻底删除需确认 | 回收站 |
| 清理闲置 | 按 3 / 7 / 14 / 30 天批量归档闲置会话 | 闲置视图 |
| 阅读长会话 | 折叠或展开消息，用 `F3` 和 `Shift+F3` 跳到下一处或上一处搜索命中 | 「会话正文」 |
| 使用面板快捷键 | `/` 聚焦搜索，`↑` / `↓` 或 `j` / `k` 切换会话，`1` / `2` 切换正文与统计，`Esc` 退出当前面板操作 | 会话库 |
| 复制消息或整轮对话 | 右键消息卡片，选择「复制本条全文」或「复制本轮对话」。折叠的正文也可完整复制 | 「会话正文」 |
| 查看或复制详情统计 | 查看轮次、工具调用、改动文件和可用的 Token 计数，可一键复制 Markdown 摘要 | 「详情统计」 |
| 管理标签 | 新建、查找、筛选、重命名、合并、移除或按标签批量导出。可在预览添加已有标签 | 「标签」、会话预览 |
| 导出 / 批量导出 | 单条导出 `.md`，或批量导出到独立目录并生成 `index.md`；设置可开启凭据脱敏、YAML Frontmatter 与默认关闭的助手活动摘要 | 预览工具栏、批量栏、「标签」、设置 |
| 让 AI 自助查历史 | 直接在对话中让 AI 查找旧会话，通过本地只读 `history` MCP 渐进检索并脱敏；可随时一键关闭 | 对话窗口、「设置 → AI 历史检索」 |
| 上下文换窗提醒 | 默认「不提醒」；可按需切换「自动避让同类插件」或「始终开启」，自定义阈值与提醒方式 | 「设置 → 上下文超比例换窗提醒」 |
| 存储体积体检 | 只读扫描占用与内存。体积前 10 项可打开日志或在文件管理器中定位，包括仍有文件的孤儿会话 | 「设置 → 对话库存储体积体检」 |
| 自定义角色名称 | 输入用户和助手名称并预览。保存后应用到消息卡片和 Markdown，留空使用当前语言的默认名称 | 「设置 → 消息卡片角色名称」 |
| 打开面板 | 左侧栏入口（需 CDP）/ 右侧插件菜单 / 对话指令 | 多处 |

工作区优先按宿主项目栏顺序排列，未归属固定在末尾。预览中可按 `F3` 和 `Shift+F3` 循环跳转并展开命中的折叠消息，也可打开原始日志目录。

标签按会话状态统计，批量操作会跳过本地与宿主标签存在冲突的会话。右键已选中的文字或消息内链接时，仍可使用宿主菜单。

---

## 🔗 与 Usage Monitor 联动

「详情统计」可自动**只读**使用 [**Usage & Speed Monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor) 或 [**AGY-Context（antigravity-context-viewer）**](https://github.com/elviscjn-cjn/antigravity-context-viewer) 的本机账本。两者都有记录时，选取有效步骤较多的账本，步数相同时优先 Usage Monitor。AGY-Context 的索引有效时，只按字节范围读取所选会话的记录。

| 指标 | 仅会话日志 | 联动本地账本 |
| :--- | :---: | :---: |
| 轮次、工具调用、文件改动 | ✅ | ✅ |
| 输入 / 缓存读取 / 输出 Token、缓存命中率、按模型拆分 | ✅ 来自会话日志（视日志完整度） | ✅ 来自本机只读账本 |
| 思考 / 回复 Token 细分 | — | ✅ |
| 平均 Token/s、平均首 Token 时间（TTFT） | — | ✅ 有对应记录时显示 |
| 上下文峰值、压缩次数 | ✅ 日志记录相应数据时显示 | ✅ 账本提供峰值，可由日志补齐压缩次数 |
| 等效 API 花费、缓存节省及参考币种 | — | ✅ 有计费或单价记录时显示，币种换算需本地汇率缓存 |

<p align="center">
  <img src="docs/screenshots/preview-stats.png" width="100%" alt="详情统计：联动 Usage Monitor 只读账本的 Token 与模型用量" />
</p>

- 统计卡片会标明当前来源（`Usage Monitor`、`AGY-Context` 或「会话日志」），并区分「会话未收录」与「账本异常」。
- 等效 API 花费按已定价的用量估算，参考汇率来自本地缓存。实际账单与订阅额度以服务商为准。
- 两个账本都没有可用记录时，自动回退到可用的会话日志计数。两个监控插件的数据均以只读方式访问。

> 致谢：感谢 [**yuhuan-dev/antigravity-usage-monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor) 提供清晰稳定的本地用量账本格式，让会话管理得以在零侵入前提下呈现更完整的单会话用量与速度统计。

---

## 🤝 与 Obsidian Prism 协同（零冲突）

本插件与 [**Obsidian Prism**](https://github.com/RMvdesi/obsidian-prism) 可安全共存、零冲突协同，两者分工清晰且互不干扰：

- **上下文提醒自动避让**：在「设置 → 上下文超比例换窗提醒」选择「自动避让同类插件 (`auto`)」时，会自动检测已启用的 Obsidian Prism `Ch24 contextGuard` 并主动让位，避免重复提醒。
- **存储体检零重复弹窗**：会话管理仅在设置页提供按需**只读**体检（新增系统可用内存展示，并只读识别 Prism 的 `conversations_archive/` 离线冷归档批次、占用体积与活跃任务状态，绝不写入对方任何文件），不会在宿主窗口叠加第二个主动告警横幅。
- **推荐搭配**：如果你希望获得更全面的**主动式内存与对话库体积体检守护**（系统可用内存与语言服务器内存监控、三档空闲提醒及离线冷归档清理），十分推荐搭配 [**Obsidian Prism**](https://github.com/RMvdesi/obsidian-prism) 一起使用，与本插件的日常会话浏览、检索、标签和只读体检形成互补。

---

## 🚀 快速安装

### 方式一：通过 AGY Market 一键安装（推荐）

在 [**AGY Market**](https://github.com/azwosile/agy-market) 侧边栏搜索 `archive-manager`（会话管理）一键安装，或直接运行：

```bash
npx --yes github:azwosile/agy-market add https://github.com/YukiKaguraA/agy-archive-manager
```

安装完成后，在 Antigravity 的 **Customizations → Plugins** 中启用 **会话管理 (Session Manager)**，后续也可直接在 AGY Market 侧边栏检测并一键更新。

### 方式二：让 AI 助手代装

使用 Antigravity Agent、Claude Code、Cursor 等 AI 助手安装时，可直接让它执行以下步骤：

```bash
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager

# 1. 运行对应系统的安装脚本（Windows 用 .\scripts\install.ps1）
./scripts/install.sh

# 2. 确认 Sidecar 运行时支持 node:sqlite（应输出 function）
node -e "import('node:sqlite').then(m => console.log(typeof m.DatabaseSync))"
```

然后提醒用户在 **Customizations → Plugins** 中启用 **会话管理 (Session Manager)**。

### 方式三：使用安装脚本

**Windows (PowerShell)：**

```powershell
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager
.\scripts\install.ps1
```

**macOS / Linux：**

```bash
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager
chmod +x scripts/install.sh
./scripts/install.sh
```

再次运行同一脚本即可更新到仓库中的最新版本。安装完成后，在 Antigravity 的 **Customizations → Plugins** 中启用 **会话管理 (Session Manager)**，即可在右侧辅助面板打开，或在对话中说「打开会话管理面板」。

---

## 🔒 权限与安全说明（Hooks & 本地 Stdio MCP）

全插件 **零第三方 npm 运行时依赖**（无 `package.json`，纯 Node.js 原生模块实现），不内置任何远程 MCP 服务，也不会上传任何会话内容：

| 组件 | 默认状态 | 外部网络 | 关闭方式 |
| :--- | :--- | :---: | :--- |
| **Sidecar 管理面板** | 启用插件后按需打开 | 仅可选检查 GitHub Release | 停用插件 |
| **生命周期 Hooks** | **默认关闭（`off`）** | 无 | 设置页保持/切回「不提醒」 |
| **本地 Stdio MCP (`history`)** | 默认开启（4 个只读工具） | 无 | 设置页一键关闭（零工具注入） |

- **Sidecar 管理面板**（`sidecars/archive_manager/sidecar.json`、`server.mjs`）：仅响应用户手动操作调用本机 `ConversationService`；SQLite 全程只读打开；备注与偏好原子写入插件自有数据目录。
- **生命周期 Hooks**（`hooks.json`、`hooks/hook-pre-invocation.mjs`、`hooks/hook-stop.mjs`）：出厂默认 `contextGuardMode: "off"`，未开启时直接退出返回 `{}`；仅只读当前会话日志尾部（`O_RDONLY | O_NOFOLLOW` 拒绝符号链接），仅在插件数据目录以可回收目录锁保存去重状态（最多 50 条），绝不修改会话或工作区文件；`hooks/run-hook.mjs` 限定输入上限 `1 MiB` 与超时 `1200ms`（宿主超时 `5s`），任何异常均 **fail-open** 返回 `{}`，绝不阻塞对话。
- **本地 Stdio MCP (`history`)**（`mcp_config.json`、`history-mcp.mjs`、`history-query.mjs`）：纯本地标准输入输出通信，4 个工具（`list_tags`、`search`、`get_brief`、`read_excerpt`）全部声明 `readOnlyHint: true`、`destructiveHint: false`、`openWorldHint: false`，无任何写入/归档/删除能力；单次 SQLite 查询完即 `close()` 不留锁；所有返回内容均强制凭据脱敏，回收站（含迁移中状态）与子代理会话在引擎底层硬排除；偏好文件损坏或策略异常时默认 **fail-closed 拒绝暴露**；设置页关闭主开关后立即返回空 `tools/list` 并通知宿主刷新，同时 `SKILL.md` 明确禁止 AI 改用终端命令绕路扫描本地历史。

---

## 🆕 v2.5.1

- **Antigravity v2.39+ 原生分叉适配**：预览消息右键新增「在原生对话中分叉」，分叉会话展示可点击的「🌿 分叉自 …」来源徽章；原有「历史节点交接分叉」默认保持开启并支持在设置页按需关闭；独立原生 `/fork` 会话在列表、存储体检与 AI 历史检索中完整保留，`/btw` 旁路追问与嵌套子代理继续排除。
- **单会话等效花费统计（联动 Usage Monitor）**：详情统计只读结合 Usage Monitor 本地账本、模型单价与汇率缓存，展示会话级与分模型等效 API 花费、缓存节省及参考币种换算，并跳过失败重试步骤防止计数虚高。
- **Obsidian Prism 协同与新版侧栏适配**：存储体检新增系统可用内存与 Prism 离线冷归档只读状态（放行 Windows 根目录 Junction），自动避让模式识别已启用的 Prism `Ch24`；侧栏入口适配新版可折叠 Plugins 区并对置顶区重复项目去重。

[查看完整更新日志](./CHANGELOG.md)

---

## ❓ 常见问题

<details>
<summary><strong>左侧栏没有出现「会话管理」入口？</strong></summary>

左侧栏入口和归档角标依赖 Chrome DevTools Protocol（CDP），需要用 `--remote-debugging-port=0` 启动 Antigravity。不开启也没关系，右侧插件菜单和对话指令都能打开面板。

</details>

<details>
<summary><strong>面板打不开，或者提示 <code>node:sqlite</code> 相关错误？</strong></summary>

Sidecar 通过 `node` 命令启动，要求 Antigravity 实际使用的 Node.js 默认启用 `node:sqlite`，例如 Node.js 22.13+（22.x LTS）或 Node.js 24 LTS。可以用上面「让 AI 助手代装」中的命令自检。

</details>

<details>
<summary><strong>预览只显示了一部分消息？</strong></summary>

预览优先读取 `transcript_full.jsonl`，可用时结合 `transcript.jsonl`；两者都缺失时回退到 FTS 摘要。较早的会话如果没有留下完整转录，就只能看到部分消息或摘要，面板会给出提示。

</details>

<details>
<summary><strong>Antigravity 更新后功能异常？</strong></summary>

归档等操作通过 Antigravity 内部的 `ConversationService` 完成，检索与预览读取内部数据文件，宿主更新可能改变这些接口。请附上 Antigravity 版本号到 [Issues](https://github.com/YukiKaguraA/agy-archive-manager/issues) 反馈。

</details>

<details>
<summary><strong>导出的 Markdown 文件在哪里？标签和备注存在哪里？</strong></summary>

导出文件默认保存在 `~/Documents/Antigravity-Exports`，可在设置选取或输入绝对路径，并按需开启「导出时自动脱敏密钥与 Token」与「附带 YAML Frontmatter（适配 Obsidian）」（两项默认关闭）。单条导出每次生成独立文件，批量导出会创建独立目录及 `index.md` 索引，面板里均可一键定位。标签通过宿主服务更新并读回核对；备注与旧版本留下的本地标签记录保存在 Sidecar 数据目录。Antigravity 2.35.2 可能忽略清空最后一个标签的请求，面板会读回核对，未生效时提示并保留本地记录。

</details>

<details>
<summary><strong>为什么没有收到上下文用量换窗提醒？如何开启或与其他插件共存？</strong></summary>

从 `v2.5.0` 起，上下文换窗提醒默认设为 **「不提醒 (`off`)」** 以免打扰。如需开启，请进入 **「设置 → 上下文超比例换窗提醒」**，将运行模式改为 **「自动避让同类插件 (`auto`)」** 或 **「始终开启 (`on`)」**：

- **自动避让同类插件**：会自动检测已启用的其他上下文守卫钩子插件并主动退让，避免重复提醒。
- **自定义阈值与方式**：可设置预警比例（`50%–95%`，默认 `75%`）、紧急比例（`60%–98%`，默认 `90%`）、舒适上限（默认 `400,000` Token，选「使用模型窗口上限」则按模型上限计算）以及提醒方式（仅提示条 / 提示条和高水位 AI 提醒 / 仅 AI 提醒）。
- 提醒由本地钩子只读解析当前会话实测 Token 触发，直接通过 `systemMessage` 呈现并附一键打开会话管理续聊的链接；压缩上下文后还会发送一次已缓解提示。

</details>

<details>
<summary><strong>AI 自助只读查历史怎么用？如何关闭或切换后未立即生效怎么办？</strong></summary>

开启后直接向 Antigravity 提问即可（例如“帮我找一下上周关于某功能的讨论”）。AI 会按 `list_tags` → `search` → `get_brief` → `read_excerpt` 三步渐进读取脱敏摘要与局部摘录（默认上限 4000 字符），避免将整段旧会话塞爆上下文。

- **随时关闭或限制范围**：在 **「设置 → AI 历史检索（MCP 工具注入）」** 中关闭主开关后，MCP 立即返回空工具列表 `[]`（0 工具定义、0 注入）并拒绝一切工具调用，`SKILL.md` 也禁止 AI 用终端绕路扫盘，完全还原 `v2.4.3` 状态；也可单独关闭「包含已归档会话」。回收站与子代理会话始终硬排除。
- **切换后未即时刷新**：切换主开关时会立即向宿主发送 `notifications/tools/list_changed`，但如果当前已打开的旧窗口仍缓存着旧工具列表，**新开一个会话**即可生效（首次安装后若未拉起 MCP，重启一次 Antigravity 即可）。

</details>

---

<details>
<summary><strong>🔧 运行要求与数据来源（点击展开）</strong></summary>

- **Google Antigravity**：设计目标为 Antigravity 2.35.0。面板和进程生命周期使用公开的 Sidecar 机制，参见 [Antigravity Sidecar 文档](https://antigravity.google/docs/sidecars/)。
- **会话数据**：归档等操作通过内部 `ConversationService` 提交；搜索和预览读取内部 SQLite 摘要索引和转录文件，其中 SQLite 以只读方式打开。Antigravity 更新可能改变这些接口和数据格式。
- **Node.js**：Sidecar 启动命令是 `node`，要求 Antigravity 实际启动的 Node.js 默认启用 `node:sqlite`，例如 Node.js 22.13+（22.x LTS 分支）或 Node.js 24 LTS。详见 [Node.js SQLite 文档](https://nodejs.org/api/sqlite.html)。
- **左侧栏快捷入口（可选）**：入口和归档角标依赖 Antigravity 的界面结构和 CDP，使用时以 `--remote-debugging-port=0` 启动 Antigravity。

</details>

<details>
<summary><strong>📁 目录结构与回归测试（点击展开）</strong></summary>

#### 目录结构

```text
agy-archive-manager/
├── plugin.json                         # 插件清单与元信息
├── agy-market.json                     # AGY Market 市场伴随配置
├── hooks.json                          # 生命周期钩子清单（上下文换窗提醒，默认关闭）
├── mcp_config.json                     # 本地只读 history Stdio MCP 配置
├── logo.svg                            # 插件图标
├── README*.md                          # 五语说明文档
├── CHANGELOG.md                        # 更新日志
├── LICENSE                             # MIT 开源协议
├── docs/
│   ├── benchmark-v2.3.0.md             # v2.3.0 历史库基准测试报告
│   └── screenshots/                    # 主图、演示动画与界面预览截图
├── hooks/
│   ├── run-hook.mjs                    # 钩子标准输入有界读取与 fail-open 外壳
│   ├── hook-pre-invocation.mjs         # PreInvocation 换窗提醒入口
│   └── hook-stop.mjs                   # Stop 用量采样与压缩缓解记录入口
├── scripts/
│   ├── install.ps1                     # Windows 一键安装 / 更新脚本
│   └── install.sh                      # macOS / Linux 一键安装 / 更新脚本
├── skills/
│   └── archive-manager/
│       └── SKILL.md                    # 对话唤醒与渐进查历史策略定义
├── sidecars/
│   └── archive_manager/
│       ├── sidecar.json                # Sidecar 进程与面板入口配置
│       ├── server.mjs                  # 本地 HTTP + ConversationService 后端
│       ├── server-locale.mjs           # 五语后端提示与 Markdown 导出文案
│       ├── search.mjs                  # 检索调度与取消控制
│       ├── search-worker.mjs           # FTS5 / 流式正文检索工作线程
│       ├── conversation-stats.mjs      # 会话卡片基础统计（轮次/文件/体积）
│       ├── session-detail-stats.mjs    # 详情统计与 Usage Monitor 只读账本读取
│       ├── session-handoff.mjs         # 脱敏交接简报与节点分叉构建
│       ├── handoff-locale.mjs          # 五语交接简报文案
│       ├── transcript-tail.mjs         # 会话日志有界流式头/尾读取与校验
│       ├── markdown-export.mjs         # Markdown 导出、凭据脱敏与 Frontmatter
│       ├── models-service.mjs          # 官方模型实时拉取与默认选择解析
│       ├── context-guard.mjs           # 上下文超比例换窗提醒与同类插件避让
│       ├── history-query.mjs           # 纯只读渐进历史检索引擎
│       ├── history-mcp.mjs             # 零依赖本地 Stdio MCP 服务器
│       ├── storage-health.mjs          # 对话库存储体积只读体检
│       ├── plugin-updater.mjs          # 版本检查与安全自更新校验
│       ├── sidebar_injector.mjs        # 左侧栏快捷入口注入器（可选 CDP）
│       └── index.html                  # 单文件前端双栏管理面板
├── tools/
│   └── benchmark-history.mjs           # 万条历史库性能基准脚本
└── test/                               # 本地回归测试套件
```

#### 本地回归测试

测试使用 Node.js 22.15+（22.x LTS 分支）或 Node.js 24 LTS，在仓库根目录运行：

```sh
node --test
```

测试仅使用模拟的 Antigravity 服务和临时会话数据。

</details>

---

## 📄 开源协议

本项目基于 [MIT License](./LICENSE) 开源。

<p align="right"><a href="#readme-top">⬆ 回到顶部</a></p>
