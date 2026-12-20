// Shared browser harness, mock /api/* state, and theme definitions for
// `tools/render-hero.mjs` and `tools/render-demo.mjs`.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUT_DIR = join(ROOT, 'docs/screenshots');
export const WIDTH = 1000;
export const HEIGHT = 640;

export const THEMES = {
  light: {
    '--background': '#f8fafc', '--card': '#ffffff', '--sidebar': '#f1f5f9',
    '--foreground': '#0f172a', '--muted-foreground': '#64748b', '--border': '#e2e8f0',
    '--primary': '#6366f1', '--primary-foreground': '#ffffff', 'color-scheme': 'light',
  },
  dark: {
    '--background': '#0b0e14', '--card': '#121620', '--sidebar': '#0f131b',
    '--foreground': '#e2e8f0', '--muted-foreground': '#8b95a7', '--border': '#232a37',
    '--primary': '#818cf8', '--primary-foreground': '#0b0e14', 'color-scheme': 'dark',
  },
};

export function findBrowser(argv = process.argv) {
  const i = argv.indexOf('--browser');
  if (i > -1 && argv[i + 1]) return argv[i + 1];
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const hit = candidates.find((p) => existsSync(p));
  if (!hit) throw new Error('No Chrome/Edge found. Pass --browser <path> or set CHROME_PATH.');
  return hit;
}

export function loadPanelHtml() {
  return readFileSync(join(ROOT, 'sidecars/archive_manager/index.html'), 'utf8');
}

export function loadPluginVersion() {
  return JSON.parse(readFileSync(join(ROOT, 'plugin.json'), 'utf8')).version;
}

// Fictional demo data, shaped like the real /api responses.
export function buildMockScript({ version, turns = 1 }) {
  const now = Date.now();
  const h = 3600_000;
  const item = (id, title, project, hoursAgo, steps, extra = {}) => ({
    id, title, project, projectId: project, projectKey: 'project:' + project, projectLabel: project, stepCount: steps,
    lastModifiedMs: now - hoursAgo * h, lastModified: new Date(now - hoursAgo * h).toISOString(),
    archived: false, pinned: false, starred: false, isRunning: false, tags: [], note: '', summary: '', matchSnippet: '',
    ...extra,
  });
  const items = [
    item('c1', 'Antigravity Sidecar 架构与 API 调研', 'demo-workspace', 2, 42,
      { pinned: true, starred: true, tags: ['架构', 'Sidecar'], note: '已确认官方 ConversationService Connect API 调用规范',
        forkChildrenCount: 2, forkChildren: [
          { id: 'c3', title: 'TypeScript AST Refactoring Helper', archived: false },
          { id: 'c6', title: 'Sidecar 安装与自定义端口笔记', archived: true },
        ] }),
    item('c2', 'Multi-Agent Task Orchestration Pipeline', 'agent-sdk', 3, 86, { pinned: true, isRunning: true, tags: ['Workflow'] }),
    item('c3', 'TypeScript AST Refactoring Helper', 'demo-workspace', 6, 64, {
      starred: true, tags: ['TypeScript'], forkParentId: 'c1',
      forkParentTitle: 'Antigravity Sidecar 架构与 API 调研', forkParentExists: true,
    }),
    item('c4', 'Docker Compose Local Dev Environment', 'infra-kit', 26, 29, { tags: ['Docker'] }),
    item('c5', 'README 美化与双主题主图', 'archive-manager', 30, 18, { tags: ['Docs'] }),
    item('c6', 'Sidecar 安装与自定义端口笔记', 'demo-workspace', 96, 33, {
      archived: true, tags: ['Sidecar'], forkParentId: 'c1',
      forkParentTitle: 'Antigravity Sidecar 架构与 API 调研', forkParentExists: true,
    }),
    item('c7', 'Sidecar 导出目录验证', 'archive-manager', 120, 19, { archived: true, tags: ['Sidecar'] }),
  ];
  const messages = [
    { role: 'user', stepIndex: 0, timestamp: '2026-11-26 15:10:12',
      content: '帮我梳理一下 Antigravity 插件 Sidecar 的进程生命周期、本地只读索引以及官方 ConversationService API 的调用方式。' },
    { role: 'assistant', stepIndex: 3, timestamp: '2026-11-26 15:11:05', activity: {
      toolCount: 3,
      tools: [{ name: 'view_file', count: 1 }, { name: 'write_to_file', count: 1 }, { name: 'run_command', count: 1 }],
      files: [{ name: 'notes.md', path: '/demo/workspace/notes.md', action: 'write' }],
      commands: ['node --test'],
    }, content: [
      '已经帮你完整梳理好 **Antigravity Sidecar 架构要点**，核心分为以下四层：',
      '',
      '### 1. Sidecar 托管与通信协议',
      '- 宿主会依据 `sidecars/<id>/sidecar.json` 自动拉起 Node.js 进程，并注入 `ANTIGRAVITY_LS_ADDRESS`。',
      '- 前端页面通过内置 `/preload.js` 提供的 `window.sidecar.fetch(...)` 安全访问本地 API。',
      '',
      '### 2. 官方 ConversationService Connect 接口',
      '- `ListConversations`：拉取全量活跃与已归档会话元信息及置顶/星标状态。',
      '- `UpdateConversation`：原地更新 `archived`、`pinned`、`starred` 与重命名 `title`。',
      '- `DeleteConversation`：先核验 `runState`，拦截运行中会话防止误删。',
      '',
      '### 3. 本地只读索引与正文读取策略',
      '- 检索摘要：以只读模式打开 `conversation_summaries.db` 中的 `conversations_fts` 虚表。',
      '- 正文预览：优先解析 `transcript_full.jsonl`，缺失时回退 `transcript.jsonl` 与 FTS 分片。',
      '',
      '### 4. 数据持久化隔离',
      '- 原生标签写入后读回核对，个人备注在 Sidecar 数据目录原子保存。',
    ].join('\n') },
  ];
  for (let i = 1; i < turns; i++) {
    messages.push({ ...messages[0], stepIndex:i*4, content:'第 ' + (i+1) + ' 轮 · 项目讨论与记录' },
      { role:'assistant', stepIndex:i*4+3, content:'这一轮梳理了当前的实现和验证结果。', timestamp:messages[1].timestamp });
  }
  const stats = Object.fromEntries(items.map((it, i) => [it.id, {
    turnCount: 8 + i, turnStatus: 'complete', fileCount: 3 + i, sizeBytes: 230000 * (i + 1), storageStatus: 'complete',
  }]));
  const previews = Object.fromEntries(items.map((x) => [x.id,
    { ...x, source: 'transcript_full', forkable: true, warnings: [], messageCount: messages.length, messages }]));
  return `<script>
    (() => {
      const items = ${JSON.stringify(items)};
      const previews = ${JSON.stringify(previews)};
      const stats = ${JSON.stringify(stats)};
      const now = ${now};
      const version = ${JSON.stringify(version)};
      const computeCounts = () => ({
        archived: items.filter(it => it.archived).length,
        active: items.filter(it => !it.archived).length,
        starred: items.filter(it => it.starred).length,
        stale: 0,
        all: items.length,
        trash: 0,
      });
      const preferences = {
        language: 'zh-CN',
        exportDir: '~/Documents/Antigravity-Exports',
        defaultExportDir: '~/Documents/Antigravity-Exports',
        exportRedactSecrets: false,
        exportFrontmatter: false,
        exportIncludeActivity: false,
        handoffForkEnabled: true,
        aiHistoryMcpEnabled: true,
        aiHistoryIncludeArchived: true,
        trashRetentionDays: 7,
        themeAccent: 'host',
        fontScale: 'md',
        pluginUpdateMode: 'manual',
      subscribePrerelease: false,
        userDisplayName: '',
        assistantDisplayName: '',
        trashSummary: { totalCount: 0, expiredCount: 0 },
        defaultNewSessionModel: '__current__',
        contextGuardMode: 'off',
        contextGuardDelivery: 'banner',
        contextGuardWarnPct: 75,
        contextGuardCriticalPct: 90,
        contextGuardComfortCap: 400000,
      };
      const noWorkspace = 'outside-of-project';
      const workspaces = ['demo-workspace', 'agent-sdk', 'infra-kit', 'archive-manager', 'empty-project'].map(projectId => ({
        projectId, projectKey: 'project:' + projectId, name: projectId, folders: [], createdAtMs: now - 86400_000,
      }));
      const unassignedLabels = { 'zh-CN': '无工作区', en: 'No workspace', 'zh-TW': '無工作區', ja: 'ワークスペースなし', ko: '작업공간 없음' };
      const models = [
        { modelId: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)', isDefault: true },
        { modelId: 'claude-sonnet-4', label: 'Claude Sonnet 4', isDefault: false },
      ];
      const itemById = id => items.find(item => item.id === id);
      const modelInfo = ({ sessionId, model }) => {
        const preferred = model && model !== '__follow_settings__' ? model : preferences.defaultNewSessionModel;
        const configured = models.find(entry => entry.modelId === preferred);
        const match = configured ?? models[sessionId === 'c2' ? 1 : 0];
        return {
          ok: true, models, defaultModelId: models[0].modelId, effectiveModelId: match.modelId, effectiveModelLabel: match.label,
          modelSource: configured ? 'configured' : sessionId ? 'session' : 'active',
        };
      };
      let nextId = 0;
      const createConversation = ({ projectId = noWorkspace, title, prompt, model, locale, tags = [], sourceId }) => {
        const id = 'created-' + (++nextId);
        const projectLabel = projectId === noWorkspace ? unassignedLabels[locale] : projectId;
        const created = {
          id, title: title || 'New conversation', project: projectId, projectId, projectLabel,
          projectKey: projectId === noWorkspace ? 'unassigned' : 'project:' + projectId,
          tags, note: '', archived: false, starred: false, pinned: false, isRunning: false, stepCount: Number(Boolean(prompt)),
          lastModifiedMs: Date.now(), lastModified: new Date().toISOString(),
        };
        items.unshift(created);
        previews[id] = {
          source: 'transcript_full', forkable: Boolean(prompt), warnings: [],
          messages: prompt ? [{ role: 'user', stepIndex: 0, content: prompt }] : [],
        };
        const { effectiveModelId, effectiveModelLabel, modelSource } = modelInfo({ sessionId: sourceId, model });
        return { ok: true, conversation: created, usedModel: effectiveModelId, usedModelLabel: effectiveModelLabel, modelSource, warnings: [] };
      };
      const previewHandoff = ({ conversationId, targetProjectId, locale, upToStepIndex, forkTurnLabel, forkBoundary }) => {
        const source = itemById(conversationId);
        if (!source) return { error: 'Conversation was not found' };
        const forked = upToStepIndex !== undefined;
        const messages = previews[conversationId]?.messages ?? [];
        if (forked && !messages.some(message => message.stepIndex === upToStepIndex &&
            (!forkBoundary || (message.role === forkBoundary.role && message.content === forkBoundary.content &&
              (message.timestamp ?? '') === forkBoundary.timestamp)))) return { error: 'Fork point was not found' };
        const dialogLabels = {
          'zh-CN': ['在同一工作区继续', '转移至', '从此节点分叉'],
          en: ['Continue in workspace', 'Transfer to', 'Fork from this point'],
          'zh-TW': ['在同一工作區繼續', '轉移至', '從此節點分支'],
          ja: ['同じワークスペースで続けます', '移動先', 'この時点から分岐'],
          ko: ['같은 작업공간에서 계속', '이동 대상', '이 지점에서 분기'],
        };
        const [same, cross, fork] = dialogLabels[locale] ?? dialogLabels.en;
        const target = targetProjectId || source.projectId;
        const targetLabel = target === noWorkspace ? unassignedLabels[locale] : target;
        const heading = forked ? fork + ' · ' + forkTurnLabel : target === source.projectId ? same : cross;
        const details = forked
          ? messages.filter(message => message.stepIndex <= upToStepIndex).map(message => message.content).join('\\n\\n')
          : locale === 'zh-CN'
            ? ['## 交接简报（已脱敏）', '- 来源会话：' + source.title + '（' + source.id + '）',
                '- 当前进度：已梳理 Sidecar 生命周期、只读索引与 ConversationService 调用规范',
                '- 关键文件：sidecars/archive_manager/server.mjs、index.html',
                '- 最近命令：node --test（全部通过）', '- 凭据：ANTIGRAVITY_TOKEN=[REDACTED]',
                '- 下一步：补充只读历史检索与 README 安全说明'].join('\\n')
            : ['## Handoff brief (redacted)', '- Source: ' + source.title + ' (' + source.id + ')',
                '- Progress: Sidecar lifecycle, read-only index and ConversationService calls are documented',
                '- Key files: sidecars/archive_manager/server.mjs, index.html',
                '- Last command: node --test (all passed)', '- Credential: ANTIGRAVITY_TOKEN=[REDACTED]',
                '- Next: add read-only history search and README security notes'].join('\\n');
        return {
          ok: true, sourceId: source.id, sourceTitle: source.title, sourceProjectId: source.projectId,
          sourceProjectName: source.projectLabel, sameWorkspaceDefault: true,
          defaultPrompt: heading + ' · ' + targetLabel + '\\n\\n' + details,
          stats: {
            actualTokens: forked ? null : 68400, totalSteps: forked ? upToStepIndex + 1 : source.stepCount,
            userTurns: forked ? messages.filter(message => message.stepIndex <= upToStepIndex && message.role === 'user').length : stats[source.id]?.turnCount,
          },
        };
      };
      const scanStorage = () => {
        const consumers = items.map((item, index) => ({
          id: item.id, kind: 'main', title: item.title, projectLabel: item.projectLabel, archived: item.archived,
          dbBytes: (index + 1) * 850000, walBytes: 32768, brainBytes: (index + 1) * 310000,
          canPreview: true, hasLogsDir: true, canReveal: true,
        })).map(x => ({ ...x, totalBytes: x.dbBytes + x.walBytes + x.brainBytes }));
        const mainBytes = consumers.reduce((sum, item) => sum + item.totalBytes, 0);
        consumers.push({ id: 'orphan-archive', kind: 'orphan', dbBytes: 4718592, walBytes: 0,
          brainBytes: 0, totalBytes: 4718592, canPreview: false, hasLogsDir: false, canReveal: true });
        const sum = key => consumers.reduce((total, item) => total + item[key], 0);
        const totalBytes = sum('totalBytes');
        return {
          scannedAt: Date.now(), totalBytes, conversationsBytes: sum('dbBytes') + sum('walBytes'),
          brainBytes: sum('brainBytes'), lsMemoryMb: 318, warn: false, warnReasons: [],
          osFreeMb: 12697, osTotalMb: 32768,
          coldArchive: { present: true, batchCount: 2, totalBytes: 125829120, activeTask: false },
          categories: { main: { count: items.length, bytes: mainBytes }, orphan: { count: 1, bytes: 4718592 } },
          topConsumers: consumers.sort((a, b) => b.totalBytes - a.totalBytes).slice(0, 10),
        };
      };
      const updateStatus = checkedAtMs => ({
        currentVersion: version,
        latestVersion: version,
        updateAvailable: false,
        installMode: 'archive',
        updateMode: preferences.pluginUpdateMode,
      subscribePrerelease: preferences.subscribePrerelease,
      prereleaseAvailable: preferences.subscribePrerelease && preferences.pluginUpdateMode !== 'off',
      prereleaseVersion: '2.6.0-rc3', prereleaseUrl: 'https://github.com/YukiKaguraA/agy-archive-manager/releases',
        releaseUrl: 'https://github.com/YukiKaguraA/agy-archive-manager/releases',
        checkedAtMs,
        isChecking: false,
        isUpdating: false,
        lastError: null,
      });
      const savedTags = new Set(['参考资料']);
      const tagNames = () => [...new Set([...items.flatMap(item => item.tags), ...savedTags])];
      const demoDay = new Date(now);
      const dayStart = (monthOffset = 0, day = demoDay.getDate()) =>
        new Date(demoDay.getFullYear(), demoDay.getMonth() + monthOffset, day).getTime();
      const monday = demoDay.getDate() - (demoDay.getDay() + 6) % 7;
      const yearStart = new Date(demoDay.getFullYear(), 0, 1).getTime();
      const timeRanges = new Map([
        ['today', [dayStart(), Infinity]],
        ['this_week', [dayStart(0, monday), Infinity]],
        ['last_week', [dayStart(0, monday - 7), dayStart(0, monday)]],
        ['this_month', [dayStart(0, 1), Infinity]],
        ['last_month', [dayStart(-1, 1), dayStart(0, 1)]],
        ['this_year', [yearStart, Infinity]],
        ['older', [1, yearStart]],
      ]);
      const changeTag = (from, to) => {
        const succeeded = [];
        const merged = to ? tagNames().includes(to) : false;
        if (savedTags.delete(from) && to) savedTags.add(to);
        for (const item of items) {
          if (!item.tags.includes(from)) continue;
          item.tags = [...new Set(item.tags.flatMap(tag => tag === from ? (to ? [to] : []) : [tag]))];
          succeeded.push(item.id);
        }
        return { ok: true, succeeded, unchanged: [], skipped: [], failed: [], merged };
      };
      const bookmarks = [];
      const positions = new Map();
      let revision = 0;
      const progress = id => positions.get(id) || { revision:'new', position:null };
      function previewMessages(id) {
        return (previews[id]?.messages || []).map((msg, i) => {
          const locator = { role: msg.role, stepIndex: msg.stepIndex ?? i, timestamp: msg.timestamp || '',
            contentHash: String(i + 1).padStart(64, '0') };
          return { ...msg, locator, bookmark: bookmarks.find(b => b.conversationId === id && b.contentHash === locator.contentHash) };
        });
      }
      function getHits(id, q, scope, mode) {
        const terms = mode === 'keywords' ? q.split(/\\s+/) : [q];
        return !q || scope === 'metadata' ? [] : previewMessages(id)
          .filter(m => (!scope || scope === 'all' || scope === m.role) &&
            terms.some(word => m.content.toLowerCase().includes(word)))
          .map(m => ({ ...m, snippet: m.content.slice(0, 135) }));
      }
      function reviewExcerpts({ groups,wholeTurns }) {
        let messageCount=0,bookmarkCount=0;
        for (const group of groups) {
          if (group.locators) { messageCount += group.locators.length; continue; }
          const marked = bookmarks.filter(b => b.conversationId === group.conversationId && group.bookmarkIds.includes(b.id));
          const unique = new Set(marked.map(b=>Math.floor((Number(b.contentHash)-1)/2)));
          messageCount += wholeTurns ? 2*unique.size : marked.length;
          bookmarkCount += marked.length;
        }
        return { token:'demo', failed:[], skipped:0, conversationCount:groups.length, messageCount, bookmarkCount,
          exportDir:preferences.exportDir };
      }
      const api = {
        '/api/export-selection/preview': reviewExcerpts,
        '/api/export-selection': ({title}) => ({ ok:true, filename:title+'.md', savedPath:preferences.exportDir+'/'+title+'.md' }),
        '/api/reading-position': ({ conversationId }) => progress(conversationId),
        '/api/reading-position/save': ({conversationId,locator,offsetRatio}) => {
          positions.set(conversationId, {revision:String(++revision), position:{locator,offsetRatio}});
          return progress(conversationId);
        },
        '/api/reading-position/clear': () => { positions.clear(); return {readingPositionCount:0}; },
        '/api/preferences': ({ locale, ...patch }) => ({
          ...Object.assign(preferences, patch),
          readingPositionCount: positions.size,
          contextGuardStatus: { effectiveState: preferences.contextGuardMode === 'off' ? 'disabled' : 'active', competitors: [] },
          aiHistoryStatus: {
            enabled: preferences.aiHistoryMcpEnabled,
            includeArchived: preferences.aiHistoryIncludeArchived,
            toolCount: preferences.aiHistoryMcpEnabled ? 4 : 0,
          },
        }),
        '/api/workspaces': ({ locale }) => {
          const name = unassignedLabels[locale] ?? unassignedLabels.en;
          return {
            workspaces: [...workspaces, { projectId: noWorkspace, projectKey: 'unassigned', name, folders: [], createdAtMs: null }],
            unassignedLabel: name,
          };
        },
        '/api/models': modelInfo,
        '/api/create-conversation': createConversation,
        '/api/session-handoff-preview': previewHandoff,
        '/api/transfer-conversation': ({ sourceId, targetProjectId, inheritTags, inheritPinStar, inheritGroup, inheritLocalNote, archiveSource, ...input }) => {
          const source = itemById(sourceId);
          if (!source) return { error: 'Conversation was not found' };
          const preview = previewHandoff({ ...input, conversationId: sourceId, targetProjectId });
          if (preview.error) return preview;
          const result = createConversation({
            ...input, sourceId, projectId: targetProjectId,
            prompt: input.prompt || preview.defaultPrompt,
            tags: inheritTags ? [...source.tags] : [],
          });
          const created = result.conversation;
          if (inheritPinStar) { created.pinned = source.pinned; created.starred = source.starred; }
          if (inheritGroup) created.groupId = source.groupId;
          if (inheritLocalNote) created.note = source.note;
          if (archiveSource && !source.isRunning) source.archived = true;
          if (archiveSource && source.isRunning) result.warnings.push('The source conversation is still running and was left open.');
          return {
            ...result, sourceId, sourceArchived: source.archived,
            inherited: { tags: inheritTags, pinStar: inheritPinStar, group: inheritGroup, localNote: inheritLocalNote },
          };
        },
        '/api/storage-health': scanStorage,
        '/api/reveal-logs': ({ conversationId }) => ({ ok:true, path:'/demo/brain/' + conversationId }),
        '/api/export': ({ conversationId }) => ({ ok:true, filename:conversationId+'.md', savedPath:'/demo/'+conversationId+'.md' }),
        '/api/meta/update': ({ conversationId, title, pinned, starred }) => {
          const item = itemById(conversationId);
          if (title != null) item.title = title;
          if (pinned != null) item.pinned = pinned;
          if (starred != null) item.starred = starred;
          return { ok:true };
        },
        '/api/reveal-storage': ({ conversationId }) => ({ ok: true, path: '/demo/conversations/' + conversationId + '.db' }),
        '/api/update-status': () => updateStatus(now - 3600_000),
        '/api/check-update': () => updateStatus(now),
        '/api/conversations': ({ tab, query, tag, projectKey, timePreset, forkOnly, sort, dateFrom, dateTo, searchMode, searchScope }) => {
          const scope = tab === 'active' ? items.filter(item => !item.archived)
            : tab === 'archived' ? items.filter(item => item.archived)
            : tab === 'starred' ? items.filter(item => item.starred)
            : tab === 'all' ? items : [];
          const [start, end] = timePreset === 'custom'
          ? [dateFrom ? Date.parse(dateFrom + 'T00:00:00') : -Infinity, dateTo ? Date.parse(dateTo + 'T23:59:59.999') + 1 : Infinity]
          : timeRanges.get(timePreset) || [-Infinity, Infinity];
          const q = (query || '').trim().toLowerCase();
          const filtered = scope.filter(item => item.lastModifiedMs >= start && item.lastModifiedMs < end &&
          (!tag || item.tags.includes(tag)) && (!forkOnly || item.forkParentId || item.forkChildrenCount > 0))
          .flatMap(item => {
            if (!q) return [item];
            const hits = getHits(item.id, q, searchScope, searchMode);
            if (hits.length) return [{...item, matchSnippet: hits[0].snippet, matchSource: hits[0].role}];
            const fields = [item.title, item.note, ...item.tags];
            if (searchScope !== 'metadata') fields.push(item.projectLabel);
            const meta = fields.find(value => value?.toLowerCase().includes(q));
            return meta && !['assistant', 'user'].includes(searchScope)
              ? [{...item, matchSource:'metadata', matchSnippet:meta}] : [];
          });
        let scoped = projectKey ? filtered.filter(item => item.projectKey === projectKey) : filtered;
          if (sort === 'size') scoped = scoped.map(item => ({ ...item, sizeBytes: stats[item.id]?.sizeBytes ?? null }))
            .sort((a, b) => (b.sizeBytes ?? -1) - (a.sizeBytes ?? -1) || b.lastModifiedMs - a.lastModifiedMs);
          const groupMap = new Map();
          for (const it of filtered) {
            const existing = groupMap.get(it.projectKey);
            if (!existing) {
              groupMap.set(it.projectKey, { key: it.projectKey, label: it.projectLabel, total: 1, lastModified: it.lastModified, lastModifiedMs: it.lastModifiedMs });
            } else {
              existing.total++;
              if (it.lastModifiedMs > existing.lastModifiedMs) {
                existing.lastModified = it.lastModified;
                existing.lastModifiedMs = it.lastModifiedMs;
              }
            }
          }
          const groups = [...groupMap.values()]
            .sort((a, b) => b.lastModifiedMs - a.lastModifiedMs)
            .map(({ key, label, total, lastModified }) => ({ key, label, total, lastModified }));
          return { items: projectKey ? scoped : [], groups, counts: computeCounts(), warnings: [], snapshotId: tab + ':' + q,
            groupOptions: [], page: 1, pageSize: 50, total: scoped.length,
            allTags: tab === 'trash' ? [] : tagNames() };
        },
        '/api/preview': ({ conversationId }) => {
          return { ...previews[conversationId], ...itemById(conversationId), reading:progress(conversationId), messages: previewMessages(conversationId),
          bookmarks: bookmarks.filter(b => b.conversationId === conversationId) };
        },
        '/api/search-hits': ({conversationId, query, searchScope, searchMode}) => {
        const hits = getHits(conversationId, query.toLowerCase(), searchScope, searchMode);
        return { hits: hits.slice(0,3), hasMore: hits.length > 3 };
      },
      '/api/bookmarks': () => ({ bookmarks: [...bookmarks] }),
      '/api/bookmarks/add': ({ conversationId, locator, label, note }) => {
        const bookmark = { ...locator, conversationId, label, note, title: itemById(conversationId).title,
          id: 'demo-' + Math.random(), createdAt: Date.now() };
        bookmarks.unshift(bookmark);
        return { bookmark };
      },
      '/api/bookmarks/update': ({id, label, note}) => ({
        bookmark: Object.assign(bookmarks.find(b => b.id === id), { label, note }),
      }),
      '/api/bookmarks/delete': ({id}) => {
        const index = bookmarks.findIndex(b => b.id === id);
        if (index >= 0) bookmarks.splice(index, 1);
        return { ok:true };
      },
      '/api/export-batch': ({ conversationIds, tag }) => {
          const ids = conversationIds ? [...new Set(conversationIds)] : items.filter(item => item.tags.includes(tag)).map(item => item.id);
          const batchDir = '/demo/exports/markdown-batch';
          const files = [];
          const failed = [];
          for (const [index, id] of ids.entries()) {
            const item = itemById(id);
            if (!item) {
              failed.push({ id, error: 'Conversation was not found' });
              continue;
            }
            const filename = String(index + 1).padStart(3, '0') + '_' + id + '.md';
            files.push({ id, title: item.title, filename, savedPath: batchDir + '/' + filename });
          }
          const ok = files.length > 0;
          return {
            ok, batchDir: ok ? batchDir : null, indexPath: ok ? batchDir + '/index.md' : null,
            totalRequested: ids.length, exportedCount: files.length, failed, files, warnings: [],
          };
        },
        '/api/set-archived': ({ conversationIds = [], archived, undo }) => {
          const succeeded = [];
          const unchanged = [];
          const changes = [];
          const targets = Array.isArray(undo)
            ? undo.map(ch => ({ id: ch.id, target: ch.previousArchived }))
            : conversationIds.map(id => ({ id, target: Boolean(archived) }));
          for (const { id, target } of targets) {
            const it = items.find(x => x.id === id);
            if (!it) continue;
            if (it.archived === target) {
              unchanged.push(id);
              continue;
            }
            const previousArchived = it.archived;
            it.archived = target;
            if (previews[id]) previews[id].archived = target;
            succeeded.push(id);
            changes.push({ id, previousArchived, archived: target });
          }
          return { succeeded, unchanged, failed: [], changes };
        },
        '/api/conversation-detail-stats': ({ conversationId }) => ({
          conversationId, status: 'complete', source: 'transcript_full', warnings: [],
          overview: { userTurns: 8, assistantReplies: 12, plannerSteps: 15, errorSteps: 0,
            userChars: 560, assistantChars: 10240, activeSpanMs: 1800000, ...stats[conversationId] },
          tools: {
            totalCalls: 9,
            categories: [
              { key: 'read', count: 4 },
              { key: 'search', count: 2 },
              { key: 'write', count: 2 },
              { key: 'command', count: 1 },
            ],
            byName: [
              { name: 'read_file', category: 'read', count: 4 },
              { name: 'grep_search', category: 'search', count: 2 },
              { name: 'edit_file', category: 'write', count: 2 },
              { name: 'run_command', category: 'command', count: 1 },
            ],
          },
          files: {
            totalUnique: 3, workspaceCount: 2, artifactCount: 1, scratchCount: 0,
            items: [
              { name: 'server.mjs', path: 'sidecars/archive_manager/server.mjs', kind: 'workspace', writes: 0, edits: 2, totalOps: 2, exists: true },
              { name: 'index.html', path: 'sidecars/archive_manager/index.html', kind: 'workspace', writes: 0, edits: 3, totalOps: 3, exists: true },
              { name: 'architecture-notes.md', path: 'docs/architecture-notes.md', kind: 'artifact', writes: 1, edits: 0, totalOps: 1, exists: true },
            ],
          },
          telemetry: {
            source: conversationId === 'c3' ? 'agy-context' : 'usage-monitor',
            ledgerStatus: 'ok',
            stepCount: 15,
            inputTokens: 48200,
            cacheReadTokens: 164800,
            outputTokens: 6420,
            thinkingTokens: 2180,
            responseTokens: 4240,
            totalTokens: 219420,
            cacheHitRate: 164800 / (48200 + 164800),
            avgTokPerSec: 84.6,
            avgTtftSec: 0.72,
            peakContextTokens: 68400,
            contextLimitTokens: 200000,
            peakContextRatio: 68400 / 200000,
            costUsd: 0.168, savedCostUsd: 0.238,
            pricedSteps: 15, unpricedSteps: 0,
            costCurrency: conversationId === 'c3' ? null : { code: 'CNY', rate: 7.12, date: '2026-12-09', cost: 1.19616, savedCost: 1.69456 },
            models: [
              { name: 'gemini-3-pro', steps: 11, totalTokens: 171200, costUsd: 0.123,
                costCurrency: conversationId === 'c3' ? null : { code: 'CNY', rate: 7.12, date: '2026-12-09', cost: 0.87576 } },
              { name: 'claude-sonnet-4', steps: 4, totalTokens: 48220, costUsd: 0.045,
                costCurrency: conversationId === 'c3' ? null : { code: 'CNY', rate: 7.12, date: '2026-12-09', cost: 0.3204 } },
            ],
          },
        }),
        '/api/tags': ({ snapshotId }) => {
          const tags = tagNames().map(name => {
            const matches = items.filter(item => item.tags.includes(name));
            return { name, totalCount: matches.length, activeCount: matches.filter(it => !it.archived).length,
              archivedCount: matches.filter(it => it.archived).length, starredCount: matches.filter(it => it.starred).length,
              conflictCount: 0, lastModifiedMs: Math.max(0, ...matches.map(it => it.lastModifiedMs)) };
          });
          const taggedCount = items.filter(item => item.tags.length).length;
          return { snapshotId, tags, warnings: [],
            summary: { totalTags: tags.length, taggedCount, untaggedCount: items.length - taggedCount,
              totalCount: items.length, conflictSessions: 0 } };
        },
        '/api/tags/create': ({ tag }) => {
          const alreadyExisted = tagNames().includes(tag);
          savedTags.add(tag);
          return { ok: true, tag, created: !alreadyExisted, alreadyExisted };
        },
        '/api/tags/rename': ({ oldTag, newTag }) => ({ ...changeTag(oldTag, newTag), oldTag, newTag }),
        '/api/tags/delete': ({ tag }) => ({ ...changeTag(tag), tag }),
        '/api/conversation-stats': ({ conversationIds }) => ({ stats: Object.fromEntries(conversationIds.map(id => [id, stats[id]])) }),
      };
      window.sidecar = {
        ui: { toggleConversation() {} },
        fetch: async (path, req) => {
          const data = api[path] ? api[path](JSON.parse(req?.body || '{}')) : { ok: true };
          return { ok: true, status: 200, json: async () => data };
        },
      };
    })();
  </script>`;
}

export function buildHarnessHtml({ panelHtml, theme, version, turns = 1, disableTransitions = true, extraBodyScript = '' }) {
  const vars = Object.entries(THEMES[theme]).map(([k, v]) => `${k}: ${v};`).join(' ');
  const motionCss = disableTransitions ? ' *, *::before, *::after { transition: none !important; animation: none !important; }' : '';
  const head = `<style>:root { ${vars} }${motionCss}</style>${buildMockScript({ version, turns })}`;
  return panelHtml
    .replace('<script src="/preload.js"></script>', head)
    .replace(/<\/body>/i, `${extraBodyScript}</body>`);
}
