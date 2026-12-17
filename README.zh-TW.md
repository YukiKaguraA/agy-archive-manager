<a id="readme-top"></a>

<div align="center">

<img src="logo.svg" width="96" height="96" alt="會話管理 Logo" />

# 會話管理 · Session Manager

**在 Google Antigravity 中搜尋、預覽、封存及匯出會話**

工作區瀏覽 · 全文檢索 · 免恢復預覽 · 換窗續聊與節點分支 · AI 唯讀歷史 MCP · 資源回收筒 · Markdown 批次匯出 · 五種介面語言

🌐 [简体中文](./README.md) · [English](./README.en.md) · **繁體中文** · [日本語](./README.ja.md) · [한국어](./README.ko.md)

[**📝 更新日誌**](./CHANGELOG.md) · [**📦 版本發布**](https://github.com/YukiKaguraA/agy-archive-manager/releases) · [**🐛 問題回報**](https://github.com/YukiKaguraA/agy-archive-manager/issues)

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
  <img src="docs/screenshots/hero-light.png" width="100%" alt="會話管理面板預覽，預設顯示活躍會話" />
</picture>

</div>

> **非官方社群專案聲明 (Non-Affiliation Disclaimer)**
>
> 這是獨立的開源社群外掛，與 Google LLC 無任何隸屬、贊助或官方背書關係；文中提及的 “Antigravity” 與 “Google” 僅用於說明相容性。面板支援簡體中文、English、繁體中文、日本語與한국어，並會記住所選語言。會話標題、訊息、標籤及備註依原文顯示。

---

## 🎬 功能演示

一次看懂工作區與助手活動摘要、檢索反白、`F3` 跳轉、詳細統計、去敏交接續聊彈窗、封存復原、標籤管理、AI 歷史 MCP 與提醒設定及切換語言：

<p align="center">
  <img src="docs/screenshots/demo.webp" width="100%" alt="搜尋反白、F3 跳轉、詳細統計、去敏交接續聊、封存復原、MCP 與提醒設定及切換語言操作演示" />
</p>

---

## ✨ 使用方式

從頂端切換「會話庫」、「標籤」與「設定」。「會話庫」包含活躍、已封存、收藏、全部、閒置和資源回收筒。開啟面板時預設進入「活躍」並展開最近更新的工作區，每個工作區每次最多載入 50 個會話。卡片顯示使用者輪次、步數、檔案數量與占用空間。

| 要做的事 | 操作 |
| --- | --- |
| 找到舊會話 | 選擇「原文片段」或「多關鍵字」，並可限定「全部 / 標題與備註 / 我的發言 / 助手回覆」範圍；正文命中可展開最多 3 則摘要直跳原文。 |
| 依活躍時間或日期篩選 | 在「全部時間」選擇今天、本週、上週、本月、上月、今年、更早，或指定自訂本機日期範圍。 |
| 新增或換窗續聊 | 點擊頂端「+ 新增」或預覽工具列「↪ 轉移 / 續聊」，可選工作區與官方模型、編輯去敏交接簡報並繼承標籤/備註。 |
| 從訊息節點分支 | Antigravity v2.39+ 可在訊息按右鍵選「在原生對話中分支」直達原生 Fork（支援 Git Worktree），分支會話附「🌿 分支自」來源徽章。「歷史節點交接分支」預設保持開啟（與上版一致，可在設定中按需關閉），方便跨工作區或從已封存會話節點開啟新對話。 |
| 瀏覽分支譜系 | 點選「分支自」或衍生分支，即可在原會話與分支之間跳轉。篩選列提供「僅分支」與「體積最大」排序。 |
| 檢視助手執行活動 | 展開助手訊息下方預設摺疊的「🔧 工具 / 檔案變更」摘要列，檢視工具呼叫、檔案異動與去敏指令。 |
| 封存與還原 | 使用會話卡片或預覽工具列。批次封存、批次還原和閒置清理均可復原。 |
| 使用資源回收筒 | 移入資源回收筒時先封存。還原時會回到原本的封存狀態，也可在資源回收筒內確認永久刪除。預設保留七天，可在設定選擇 1–365 天。縮短保留期會顯示到期數量，清理由例行檢查或手動確認觸發。 |
| 清理閒置會話 | 在「閒置」選擇 3、7、14 或 30 天。執行時會重新確認會話狀態。 |
| 閱讀長會話與時間軸 | 預覽提供右側響應式時間軸、提問目錄、返回上次位置與依發言人篩選，並自動記憶與還原上次閱讀進度（可於設定關閉或清除）；按 `F3` / `Shift+F3` 跳轉搜尋命中。 |
| 訊息書籤與收藏 | 為單則訊息加入本機書籤、名稱與備註（不儲存正文），在「收藏」中跨會話檢索並直跳原文；封存保留、資源回收筒隱藏、還原重現。 |
| 使用面板快捷鍵 | `/` 聚焦搜尋，`↑` / `↓` 或 `j` / `k` 切換會話，`1` / `2` 切換正文與統計，`Esc` 離開目前操作。 |
| 複製訊息或整輪對話 | 對訊息卡片按右鍵，選擇「複製本則全文」或「複製本輪對話」。已摺疊的訊息也會完整複製。 |
| 查看或複製詳細統計 | 在「詳細統計」查看輪次、工具呼叫、檔案變更與可用的 Token / 費用統計，並可複製 Markdown 摘要。 |
| 管理標籤 | 在「標籤」新增、搜尋、篩選、重新命名、合併、移除或依標籤批次匯出。也可在預覽的「標籤與備註」加入既有標籤。 |
| 匯出、精選摘錄與批次匯出 | 單筆匯出 `.md`、選取指定訊息/整輪/發言人或跨會話書籤合併匯出精選筆記（寫入前核對），或批次匯出（含 `index.md`）。設定可開啟去敏、Frontmatter 與助理活動摘要。 |
| 訂閱預發布版本 | 預設僅追蹤正式版；可於「設定 → 外掛更新」開啟預發布訂閱獨立檢視 RC，安裝 RC 始終需明確確認目標版本。 |
| 讓 AI 自助查歷史 | 直接在對話中請 AI 查詢舊會話，透過本機唯讀 `history` MCP 漸進檢索並去敏；可隨時於「設定 → AI 歷史檢索」一鍵關閉。 |
| 上下文換窗提醒 | 預設「不提醒」；可於「設定 → 上下文超比例換窗提醒」改為自動避讓同類外掛或始終開啟，並自訂閾值與提醒方式。 |
| 儲存體積體檢 | 在「設定 → 對話庫儲存體積體檢」唯讀掃描空間與記憶體。體積前 10 名可開啟記錄或定位檔案，包含有檔案留存的孤兒會話。 |
| 自訂角色名稱 | 在「設定 → 訊息卡片角色名稱」預覽並儲存使用者與助理名稱，訊息卡片與 Markdown 匯出會同步使用。留空即可採用目前語言的預設名稱。 |

<p align="center">
  <img src="docs/screenshots/preview-archived.png" width="100%" alt="已封存會話中的搜尋反白、訊息預覽與還原按鈕" />
</p>

工作區優先採用宿主專案順序，未歸屬會話排在最後。在預覽使用 `F3` 或 `Shift+F3` 可循環跳轉並展開命中的摺疊訊息，也可開啟原始記錄資料夾。標籤依會話狀態計數；若本機與宿主標籤不同，批次操作會略過該會話。對已選取的文字或訊息中的連結按右鍵，可使用宿主選單。

---

## 🔗 與 Usage Monitor / AGY-Context 聯動

「詳細統計」會自動**唯讀**使用 [**Usage & Speed Monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor) 或 [**AGY-Context（antigravity-context-viewer）**](https://github.com/elviscjn-cjn/antigravity-context-viewer) 的本機帳本。兩者都有會話記錄時，採用有效步驟較多者，步數相同則優先使用 Usage Monitor。AGY-Context 的索引有效時，只依位元組範圍讀取所選會話。

| 指標 | 僅會話記錄 | 聯動本機帳本 |
| :--- | :---: | :---: |
| 輪次、工具呼叫、檔案變更 | ✅ | ✅ |
| 輸入 / 快取讀取 / 輸出 Token、快取命中率、依模型拆分 | ✅ 來自會話記錄（視記錄完整度） | ✅ 來自本機唯讀帳本 |
| 思考 / 回覆 Token 細分 | — | ✅ |
| 平均 Token/s、平均首 Token 時間（TTFT） | — | ✅ 有對應資料時顯示 |
| 上下文峰值、壓縮次數 | ✅ 有對應記錄時顯示 | ✅ 帳本提供峰值，壓縮次數可由會話記錄補齊 |
| 等效 API 費用、快取節省及參考幣別 | — | ✅ 有計費或單價資料時顯示，幣別換算使用本機快取匯率 |

<p align="center">
  <img src="docs/screenshots/preview-stats.png" width="100%" alt="詳細統計：聯動 Usage Monitor 唯讀帳本的 Token 與模型用量" />
</p>

- 統計卡片會標明目前資料來源（`Usage Monitor`、`AGY-Context` 或「會話記錄」），並區分「會話未收錄」與「帳本異常」。
- 等效 API 費用按已有價格的用量估算，換算採用本機快取匯率。實際帳單與訂閱額度以服務商為準。
- 兩個帳本都沒有可用資料時，自動回退到可用的會話記錄數值。兩個監控外掛的資料皆以唯讀方式存取。

> 致謝：感謝 [**yuhuan-dev/antigravity-usage-monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor) 提供清晰穩定的本機用量帳本格式，讓會話管理能在零侵入前提下呈現更完整的單會話用量與速度統計。

---

## 🤝 與 Obsidian Prism 協同（零衝突）

本外掛與 [**Obsidian Prism**](https://github.com/RMvdesi/obsidian-prism) 可安全共存、零衝突協同，職責分工明確：

- **上下文提醒自動避讓**：在「自動避讓同類外掛 (`auto`)」模式下，會自動偵測已啟用的 Obsidian Prism `Ch24 contextGuard` 並主動讓位，避免重複提醒。
- **儲存體檢零重複橫幅**：會話管理僅在設定頁提供按需**唯讀**體檢（顯示系統可用記憶體，並唯讀辨識 Prism 的 `conversations_archive/` 離線冷封存批次、體積與執行中狀態，絕不寫入對方檔案），不會在宿主視窗額外注入第二個主動警告橫幅。
- **推薦搭配**：若需要更完整的**主動式記憶體與對話庫體積體檢守護**（系統與語言伺服器記憶體監控、三段閒置提醒及離線冷封存），非常推薦搭配 [**Obsidian Prism**](https://github.com/RMvdesi/obsidian-prism) 一起使用，與本外掛的日常瀏覽、檢索與唯讀體檢互補。

---

## 🆕 v2.6.0

- **AGY-Context 與 Usage Monitor 雙帳本唯讀相容**：詳細統計自動辨識並唯讀解析兩套本機帳本（依有效步驟擇優並標明來源），僅有會話記錄時亦支援顯示上下文峰值與壓縮次數，並新增一鍵複製 Markdown 統計摘要。
- **搜尋升級、雙向分支譜系與快捷鍵**：支援限定「標題與備註 / 我的發言 / 助手回覆」搜尋、自訂本機日期區間與展開最多 3 則正文摘要直跳原文；卡片與預覽支援雙向分支跳轉，新增「僅分支」篩選、「體積最大」排序及 `/`、`j`/`k`、`1`/`2`、`Esc` 快捷鍵。
- **響應式時間軸、閱讀進度記憶與訊息書籤**：預覽右側新增依提問輪次排列的時間軸、提問目錄、返回上次位置與依發言人閱讀，並自動還原上次閱讀進度（不儲存正文，可於設定關閉或清除）；可為單則訊息加入本機書籤與備註並在「收藏」中跨會話查找。
- **精選摘錄匯出、儲存前 10 定位與預發布通道**：支援選取訊息、整輪問答、指定發言人或跨會話書籤合併匯出 Markdown（寫入前預檢並提示略過項），常規匯出可選附帶助理活動摘要；儲存體檢前 10 名支援檔案管理員定位；設定頁新增預設關閉的預發布版（Pre-release）獨立訂閱開關。

[完整更新日誌](./CHANGELOG.md)

---

## 🚀 安裝或更新

適用於 Antigravity 2.35.0 以上。Sidecar 需要可直接匯入 `node:sqlite` 的 Node.js，建議使用 22.13 以上的 22.x LTS 或 24 LTS。

### 方式一：透過 AGY Market 一鍵安裝（推薦）

在 [**AGY Market**](https://github.com/azwosile/agy-market) 側邊欄搜尋 `archive-manager`（會話管理）一鍵安裝，或直接執行：

```bash
npx --yes github:azwosile/agy-market add https://github.com/YukiKaguraA/agy-archive-manager
```

安裝完成後於 **Customizations → Plugins** 啟用 **会话管理 (Session Manager)**，後續也可直接在 AGY Market 側邊欄一鍵更新。

### 方式二：請 AI 助手代為安裝

使用 Antigravity Agent、Claude Code、Cursor 等 AI 助手時，可直接請它執行以下步驟：

```bash
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager

# 1. 執行對應系統的安裝腳本（Windows 用 .\scripts\install.ps1）
./scripts/install.sh

# 2. 確認 Sidecar 執行階段支援 node:sqlite（應輸出 function）
node -e "import('node:sqlite').then(m => console.log(typeof m.DatabaseSync))"
```

接著在 Antigravity 的 **Customizations → Plugins** 啟用 **会话管理 (Session Manager)**。

### 方式三：使用安裝腳本

**Windows（PowerShell）：**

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

從本機原始碼更新時，重新執行同一個安裝腳本即可。啟用外掛後可從右側外掛選單開啟，或在面板的「設定」切換語言，也可在對話中請助理開啟會話管理面板。

---

## 🔒 權限與安全說明（Hooks & 本機 Stdio MCP）

全外掛 **零第三方 npm 執行階段依賴**（純 Node.js 內建模組）、不含遠端 MCP 端點、絕不上傳會話內容：

| 元件 | 預設狀態 | 外部網路 | 關閉方式 |
| :--- | :--- | :---: | :--- |
| **Sidecar 面板** | 啟用後按需開啟 | 僅可選檢查 GitHub Release | 停用外掛 |
| **生命週期 Hooks** | **預設關閉（`off`）** | 無 | 設定頁維持/切回「不提醒」 |
| **本機 Stdio MCP (`history`)** | 預設開啟（4 個唯讀工具） | 無 | 設定頁一鍵關閉（零工具注入） |

<p align="center">
  <img src="docs/screenshots/preview-settings.png" width="100%" alt="設定頁中的上下文超比例換窗提醒與 AI 歷史檢索（MCP 工具注入）控制卡片" />
</p>

- **Sidecar 面板**（`sidecar.json`、`server.mjs`）：僅依手動操作呼叫本機 `ConversationService`；SQLite 全程唯讀；備註與偏好原子寫入外掛資料目錄。
- **生命週期 Hooks**（`hooks.json`、`hooks/*.mjs`）：預設 `off` 直接回傳 `{}`；僅唯讀目前會話記錄尾部（拒絕符號連結），僅於外掛資料目錄保存去重狀態（上限 50 筆）；輸入限 `1 MiB` / `1200ms`（宿主逾時 `5s`），任何異常皆 **fail-open** 靜默回傳 `{}`，絕不阻塞對話。
- **本機 Stdio MCP (`history`)**（`mcp_config.json`、`history-mcp.mjs`、`history-query.mjs`）：4 個工具（`list_tags`、`search`、`get_brief`、`read_excerpt`）均宣告唯讀無破壞性，SQLite 查完即關、強制憑證去敏並硬排除資源回收筒與子代理會話；偏好檔損壞時預設 **fail-closed** 拒絕暴露；關閉主開關後立即回傳空 `tools/list` 並通知宿主重新整理，且 `SKILL.md` 禁止 AI 改用終端指令繞路掃盤。

---

## ❓ 常見問題

**左側欄沒有快捷入口**

左側欄入口與封存計數徽章使用 Chrome DevTools Protocol（CDP）。若需要此入口，請使用 `--remote-debugging-port=0` 啟動 Antigravity。也可以從右側外掛選單開啟面板。

**面板無法開啟，或出現 SQLite 錯誤**

確認用來啟動 Sidecar 的 Node.js 可載入 `node:sqlite`，可使用上面「請 AI 助手代為安裝」中的指令檢查（應輸出 `function`）。

**部分舊會話只能看到摘要**

預覽優先使用 `transcript_full.jsonl`，可用時會結合 `transcript.jsonl`。兩者皆無法提供內容時，面板改用全文索引摘要並提示內容可能不完整。

**匯出檔案、標籤與備註放在哪裡**

Markdown 預設匯出到 `~/Documents/Antigravity-Exports`，可在設定選取資料夾或輸入絕對路徑，並按需開啟憑證去敏與 YAML Frontmatter（相容 Obsidian，兩者預設關閉）。單筆匯出建立獨立檔案，批次匯出建立專屬資料夾與 `index.md` 索引，均可於面板中定位。標籤透過宿主服務更新並讀回確認；本機備註及舊版的標籤覆寫資料存於 Sidecar 資料目錄。Antigravity 2.35.2 可能忽略清空最後一個標籤的要求，外掛會核對結果並保留本機資料。

**為什麼沒有收到上下文用量換窗提醒？如何開啟或與同類外掛共存？**

自 `v2.5.0` 起預設為 **「不提醒 (`off`)」**。如需開啟，請至 **「設定 → 上下文超比例換窗提醒」** 切換為 **「自動避讓同類外掛 (`auto`)」** 或 **「始終開啟 (`on`)」**。選擇自動避讓時會偵測已啟用的同類上下文守衛外掛並主動讓位；也可自訂預警比例（50–95%，預設 75%）、緊急比例（60–98%，預設 90%）、舒適上限（預設 400,000 Token）與提醒方式。提醒由本機鉤子唯讀解析實測 Token 觸發，並在上下文壓縮後送出一次緩解提示。

**AI 自助唯讀查歷史怎麼用？如何關閉或切換後未立即生效怎麼辦？**

開啟後直接請 Antigravity 尋找舊對話即可，AI 會透過本機 `history` MCP 依 `list_tags` → `search` → `get_brief` → `read_excerpt` 漸進讀取去敏摘要與局部摘錄（預設上限 4000 字元）。在 **「設定 → AI 歷史檢索（MCP 工具注入）」** 關閉主開關後，MCP 立即回傳空清單 `[]` 達成零工具注入，且 `SKILL.md` 禁止 AI 用終端繞路掃盤（還原 `v2.4.3` 狀態）；資源回收筒與子代理會話始終硬排除。若切換後目前視窗仍快取舊清單，**新開一個會話**即可生效（首次安裝後若 MCP 尚未啟動，重啟一次 Antigravity 即可）。

**更新 Antigravity 後功能異常**

封存使用宿主的 `ConversationService`。搜尋及預覽以唯讀方式查詢 SQLite 索引，並讀取會話轉錄。若更新後發生問題，請附上 Antigravity 版本回報。[回報問題](https://github.com/YukiKaguraA/agy-archive-manager/issues) · [Sidecar 文件](https://antigravity.google/docs/sidecars/)

---

## 🛠️ 開發與驗證

在儲存庫根目錄執行 `node --test`，測試使用模擬服務與暫存會話。以 Node.js 22.15 以上的 22.x LTS 或 24 LTS 執行測試。[歷史會話效能基準](https://github.com/YukiKaguraA/agy-archive-manager/blob/v2.3.0/docs/benchmark-v2.3.0.md)

---

## 📄 開源授權

本專案基於 [MIT License](./LICENSE) 開源。

<p align="right"><a href="#readme-top">⬆ 回到頂部</a></p>
