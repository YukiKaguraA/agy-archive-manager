import { execFile } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const OFFICIAL_GITHUB_REPO = 'YukiKaguraA/agy-archive-manager';
export const GITHUB_RELEASE_API_URL =
  `https://api.github.com/repos/${OFFICIAL_GITHUB_REPO}/releases/latest`;
export const RAW_MANIFEST_URL =
  `https://raw.githubusercontent.com/${OFFICIAL_GITHUB_REPO}/main/plugin.json`;
export const RELEASES_PAGE_URL =
  `https://github.com/${OFFICIAL_GITHUB_REPO}/releases`;
export const CHECK_TTL_MS = 30 * 60 * 1000;
export const RETRY_COOLDOWN_MS = 60 * 1000;
const MIN_ARCHIVE_BYTES = 1024;
const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;

export const TRUSTED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'raw.githubusercontent.com',
  'objects.githubusercontent.com',
  'codeload.github.com',
  'release-assets.githubusercontent.com',
]);

const SEMVER_RE =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

export function isValidSemver(value) {
  return typeof value === 'string' && SEMVER_RE.test(value.trim());
}

function parseSemverParts(value) {
  const match = typeof value === 'string' ? value.trim().match(SEMVER_RE) : null;
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4] ? match[4].split('.') : [],
  };
}

/**
 * Compares two SemVer strings (`> 0` if `a > b`, `< 0` if `a < b`, `0` if equal).
 */
export function compareSemver(a, b) {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  if (!pa || !pb) return 0;
  for (const key of ['major', 'minor', 'patch']) {
    if (pa[key] !== pb[key]) return pa[key] - pb[key];
  }
  if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
  if (pa.pre.length === 0) return 1;
  if (pb.pre.length === 0) return -1;
  const maxLen = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < maxLen; i++) {
    const la = pa.pre[i];
    const lb = pb.pre[i];
    if (la === undefined) return -1;
    if (lb === undefined) return 1;
    if (/^rc\d+$/.test(la) && /^rc\d+$/.test(lb)) {
      const left = BigInt(la.slice(2)), right = BigInt(lb.slice(2));
      if (left !== right) return left < right ? -1 : 1;
    }
    const na = /^\d+$/.test(la) ? Number(la) : null;
    const nb = /^\d+$/.test(lb) ? Number(lb) : null;
    if (na !== null && nb !== null) {
      if (na !== nb) return na - nb;
    } else if (na !== null) {
      return -1;
    } else if (nb !== null) {
      return 1;
    } else if (la !== lb) {
      return la < lb ? -1 : 1;
    }
  }
  return 0;
}

export function isTrustedHttpsUrl(rawUrl) {
  try {
    const url = new URL(String(rawUrl || '').trim());
    return url.protocol === 'https:' && TRUSTED_DOWNLOAD_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function defaultRunExecFile(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, timeout: 30000, ...opts }, (err, stdout, stderr) => {
      if (err) {
        const detail = String(stderr || stdout || err.message || '').trim();
        reject(new Error(detail || err.message));
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function isProtectedCopyEntry(srcPath) {
  const name = basename(String(srcPath || '')).toLowerCase();
  return name !== '.git' &&
    name !== '.data' &&
    name !== 'node_modules' &&
    name !== '.agy-market-receipt.json' &&
    !name.startsWith('.update-staging-');
}

function pruneExtraneousFiles(targetDir, referenceDir) {
  if (!existsSync(targetDir) || !existsSync(referenceDir)) return;
  let names = [];
  try {
    names = readdirSync(targetDir);
  } catch {
    return;
  }
  for (const name of names) {
    const targetChild = join(targetDir, name);
    if (!isProtectedCopyEntry(targetChild)) continue;
    const refChild = join(referenceDir, name);
    if (!existsSync(refChild)) {
      try {
        rmSync(targetChild, { recursive: true, force: true });
      } catch {}
    } else if (existsSync(refChild) && lstatSync(targetChild).isDirectory() && lstatSync(refChild).isDirectory()) {
      pruneExtraneousFiles(targetChild, refChild);
    }
  }
}

function hasAnySymlink(dir) {
  for (const name of readdirSync(dir)) {
    const child = join(dir, name);
    const stat = lstatSync(child);
    if (stat.isSymbolicLink()) return true;
    if (stat.isDirectory() && hasAnySymlink(child)) return true;
  }
  return false;
}

function locateExtractedPluginRoot(extractDir) {
  if (existsSync(join(extractDir, 'plugin.json'))) return extractDir;
  try {
    for (const name of readdirSync(extractDir)) {
      const sub = join(extractDir, name);
      if (lstatSync(sub).isDirectory() && existsSync(join(sub, 'plugin.json'))) return sub;
    }
  } catch {}
  return null;
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function detectArchiveKind(buf, url) {
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) return 'targz';
  if (buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b) return 'zip';
  if (/\.tar\.gz(?:$|\?)|\.tgz(?:$|\?)/i.test(url)) return 'invalid';
  return 'invalid';
}

function selectReleaseDownloadUrls(release) {
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const preferred = [];
  const fallback = [];
  for (const asset of assets) {
    const name = String(asset?.name || '');
    const url = asset?.browser_download_url;
    if (!isTrustedHttpsUrl(url)) continue;
    if (name === 'archive-manager.tar.gz') preferred.unshift(url);
    else if (/\.(?:tar\.gz|tgz|zip)$/i.test(name)) preferred.push(url);
  }
  if (isTrustedHttpsUrl(release?.tarball_url)) fallback.push(release.tarball_url);
  if (isTrustedHttpsUrl(release?.zipball_url)) fallback.push(release.zipball_url);
  return [...new Set([...preferred, ...fallback])];
}

/**
 * Creates a self-contained plugin update checker and applier with Git and archive channels.
 */
export function createPluginUpdater({
  pluginRoot,
  dataDir,
  getUpdateMode = () => 'manual',
  getSubscribePrerelease = () => false,
  fetchImpl = (...args) => globalThis.fetch(...args),
  runExecFile = defaultRunExecFile,
  onRestart = () => {},
  t = (key, ...args) => (args.length ? `${key}:${args.join(',')}` : key),
  now = () => Date.now(),
  platform = process.platform,
  nodeExec = process.execPath || 'node',
} = {}) {
  const state = {
    latestVersion: '',
    releaseUrl: '',
    downloadUrls: [],
    checkedAtMs: 0,
    lastAttemptMs: 0,
    isChecking: false,
    isUpdating: false,
    lastError: null,
    lastUpdateResult: null,
    inFlightCheck: null,
    inFlightUpdate: null,
    inFlightTarget: null,
    lastAutoAttemptVersion: '',
  };

  function readInstalledVersion() {
    const manifest = readJsonSafe(join(pluginRoot, 'plugin.json'));
    const raw = typeof manifest?.version === 'string' ? manifest.version.trim().replace(/^v/i, '') : '';
    return isValidSemver(raw) ? raw : '0.0.0';
  }

  function getInstallMode() {
    return existsSync(join(pluginRoot, '.git')) ? 'git' : 'archive';
  }

  function isInstalledPluginDir() {
    return String(pluginRoot || '').replace(/\\/g, '/').toLowerCase().includes('/.gemini/config/plugins/');
  }

  // Each preference transition revokes old candidates, including unresolved checks.
  let policy;
  function syncPolicy() {
    const mode = getUpdateMode(), subscribed = getSubscribePrerelease() === true;
    if (policy?.mode !== mode || policy.subscribed !== subscribed) {
      policy = { mode, subscribed };
      Object.assign(state, {
        latestVersion: '', releaseUrl: '', downloadUrls: [], checkedAtMs: 0,
        lastAttemptMs: 0, lastAutoAttemptVersion: '', lastError: null,
        prerelease: null, prereleaseError: null, inFlightCheck: null, isChecking: false,
      });
    }
    return policy;
  }

  function getStatus() {
    const { subscribed, mode } = syncPolicy();
    const currentVersion = readInstalledVersion();
    const latestVersion = state.latestVersion || '';
    const updateAvailable = Boolean(
      latestVersion && isValidSemver(latestVersion) && compareSemver(latestVersion, currentVersion) > 0
    );
    return {
      currentVersion,
      latestVersion,
      updateAvailable,
      installMode: getInstallMode(),
      updateMode: mode,
      subscribePrerelease: subscribed,
      prereleaseVersion: state.prerelease?.latestVersion ?? '',
      prereleaseUrl: state.prerelease?.releaseUrl ?? '',
      prereleaseAvailable: Boolean(state.prerelease && compareSemver(state.prerelease.latestVersion, currentVersion) > 0),
      prereleaseError: state.prereleaseError,
      releaseUrl: state.releaseUrl || RELEASES_PAGE_URL,
      checkedAtMs: state.checkedAtMs,
      isChecking: state.isChecking,
      isUpdating: state.isUpdating,
      lastError: state.lastError,
      lastUpdateResult: state.lastUpdateResult,
    };
  }

  function releaseInfo(release, preview) {
    const tag = String(release?.tag_name || '').trim();
    if (release?.draft || !isValidSemver(tag) || Boolean(parseSemverParts(tag).pre.length) !== preview ||
        (preview ? release.prerelease !== true : Boolean(release.prerelease))) return null;
    const latestVersion = tag.replace(/^v/i, '');
    // A preview may never resolve to a moving branch or a different release.
    const repo = 'https://github.com/' + OFFICIAL_GITHUB_REPO;
    const api = 'https://api.github.com/repos/' + OFFICIAL_GITHUB_REPO;
    const downloadUrls = selectReleaseDownloadUrls(release).filter(raw => {
      if (!preview) return true;
      const url = new URL(raw);
      const target = url.origin + url.pathname;
      return target.startsWith(repo + '/releases/download/' + tag + '/') ||
        target === api + '/tarball/' + tag || target === api + '/zipball/' + tag ||
        target === repo + '/archive/refs/tags/' + tag + '.tar.gz';
    });
    if (!downloadUrls.length) {
      downloadUrls.push('https://github.com/' + OFFICIAL_GITHUB_REPO + '/archive/refs/tags/' + tag + '.tar.gz');
    }
    const releaseUrl = RELEASES_PAGE_URL + '/tag/' + tag;
    return { latestVersion, releaseUrl, downloadUrls };
  }

  async function githubJson(url, currentVersion) {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'agy-archive-manager/' + currentVersion,
        'Cache-Control': 'no-cache',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  async function fetchPrerelease(currentVersion) {
    const list = await githubJson(GITHUB_RELEASE_API_URL.replace(/\/latest$/, '?per_page=100'), currentVersion);
    if (!Array.isArray(list)) throw new Error(t('updatePackageInvalid'));
    let best = null;
    for (const release of list) {
      const info = releaseInfo(release, true);
      if (info && (!best || compareSemver(info.latestVersion, best.latestVersion) > 0)) best = info;
    }
    return best;
  }

  async function fetchRemoteReleaseInfo(currentVersion) {
    let lastErr;
    try {
      const release = releaseInfo(await githubJson(GITHUB_RELEASE_API_URL, currentVersion), false);
      if (!release) throw new Error('Invalid GitHub release version');
      return release;
    } catch (err) {
      lastErr = err;
    }

    try {
      const res = await fetchImpl(RAW_MANIFEST_URL, {
        method: 'GET',
        headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const manifest = await res.json();
      const rawVer = String(manifest?.version || '').trim();
      if (!isValidSemver(rawVer) || parseSemverParts(rawVer).pre.length) throw new Error('Invalid remote manifest version');
      const latestVersion = rawVer.replace(/^v/i, '');
      return {
        latestVersion,
        releaseUrl: `${RELEASES_PAGE_URL}/tag/v${latestVersion}`,
        downloadUrls: [
          `https://github.com/${OFFICIAL_GITHUB_REPO}/archive/refs/tags/v${latestVersion}.tar.gz`,
          `https://github.com/${OFFICIAL_GITHUB_REPO}/archive/refs/heads/main.tar.gz`,
        ],
      };
    } catch (err) {
      throw lastErr || err;
    }
  }

  async function verifyCoreJsSyntax(rootDir) {
    const files = [
      join(rootDir, 'sidecars', 'archive_manager', 'server.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'server-locale.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'sidebar_injector.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'conversation-stats.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'search.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'search-worker.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'plugin-updater.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'session-detail-stats.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'models-service.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'session-handoff.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'handoff-locale.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'storage-health.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'transcript-tail.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'context-guard.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'history-query.mjs'),
      join(rootDir, 'sidecars', 'archive_manager', 'history-mcp.mjs'),
      join(rootDir, 'hooks', 'hook-pre-invocation.mjs'),
      join(rootDir, 'hooks', 'hook-stop.mjs'),
      join(rootDir, 'hooks', 'run-hook.mjs'),
    ];
    const pending = new Set(files.filter(existsSync));
    const checked = new Set();
    const relativeImport = /^\s*(?:import(?:\s+[^'";`]+?\s+from)?|export\s+(?:\*|\{[^}]*\})\s+from)\s*(['"])(\.{1,2}\/[^'"\r\n]+)\1/gm;
    for (const file of pending) {
      checked.add(file);
      if (!/\.[cm]?js$/iu.test(file)) continue;
      if (nodeExec) await runExecFile(nodeExec, ['--check', file]);
      const source = readFileSync(file, 'utf8');
      for (const [, , specifier] of source.matchAll(relativeImport)) {
        const dependency = resolve(dirname(file), specifier);
        const path = relative(rootDir, dependency);
        if (isAbsolute(path) || path === '..' || path.startsWith('..' + sep) ||
            !existsSync(dependency) || !lstatSync(dependency).isFile()) throw new Error(t('updatePackageInvalid'));
        if (!checked.has(dependency)) pending.add(dependency);
      }
    }
  }

  function validatePackagedHooks(rootDir, version) {
    const manifestPath = join(rootDir, 'hooks.json');
    const hooksDir = join(rootDir, 'hooks');
    const guardModule = join(rootDir, 'sidecars', 'archive_manager', 'context-guard.mjs');
    if (compareSemver(version, '2.4.2-rc1') < 0 && !existsSync(manifestPath) && !existsSync(hooksDir) && !existsSync(guardModule)) return;
    const guard = readJsonSafe(manifestPath)?.['archive-manager-context-guard'];
    const hooks = [['PreInvocation', 'hook-pre-invocation.mjs'], ['Stop', 'hook-stop.mjs']];
    if (!guard || hooks.some(([event, file]) => !Array.isArray(guard[event]) ||
        !guard[event].some(hook => hook?.type === 'command' && hook.command === 'node hooks/' + file) ||
        !existsSync(join(hooksDir, file))) ||
        !existsSync(join(hooksDir, 'run-hook.mjs')) ||
        !existsSync(guardModule) ||
        !existsSync(join(rootDir, 'sidecars', 'archive_manager', 'transcript-tail.mjs'))) {
      throw new Error(t('updatePackageInvalid'));
    }
  }

  function validatePackagedMcp(rootDir, version) {
    if (compareSemver(version, '2.4.4-rc1') < 0) return;
    const config = readJsonSafe(join(rootDir, 'mcp_config.json'));
    const server = config?.mcpServers?.history ?? config?.mcpServers?.['archive-manager-history'];
    const moduleDir = join(rootDir, 'sidecars', 'archive_manager');
    if (server?.command !== 'node' || !Array.isArray(server.args) ||
        server.args[0] !== '${PLUGIN_ROOT}/sidecars/archive_manager/history-mcp.mjs' ||
        !['history-mcp.mjs', 'history-query.mjs'].every(file => {
          const path = join(moduleDir, file);
          return existsSync(path) && lstatSync(path).isFile();
        })) {
      throw new Error(t('updatePackageInvalid'));
    }
  }

  async function extractArchive(archivePath, extractDir, kind) {
    if (kind === 'targz') {
      await runExecFile('tar', ['-xzf', archivePath, '-C', extractDir]);
    } else if (kind === 'zip') {
      if (platform === 'win32') {
        const quotedZip = archivePath.replace(/'/g, "''");
        const quotedDest = extractDir.replace(/'/g, "''");
        await runExecFile('powershell.exe', [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${quotedZip}', '${quotedDest}')`,
        ]);
      } else {
        await runExecFile('unzip', ['-oq', archivePath, '-d', extractDir]);
      }
    } else {
      throw new Error(t('updatePackageInvalid'));
    }
  }

  async function checkForUpdate({ force = false } = {}) {
    const owner = syncPolicy();
    if (owner.mode === 'off' && !force) return getStatus();
    if (state.inFlightCheck) return state.inFlightCheck;
    const currentMs = now();
    if (!force) {
      if (state.checkedAtMs > 0 && currentMs - state.checkedAtMs < CHECK_TTL_MS) {
        return getStatus();
      }
      if (state.lastAttemptMs > 0 && currentMs - state.lastAttemptMs < RETRY_COOLDOWN_MS) {
        return getStatus();
      }
    }

    state.inFlightCheck = (async () => {
      state.isChecking = true;
      state.lastAttemptMs = now();
      const currentVersion = readInstalledVersion();
      try {
        const [stable, preview] = await Promise.allSettled([
          fetchRemoteReleaseInfo(currentVersion),
          owner.subscribed && owner.mode !== 'off' ? fetchPrerelease(currentVersion) : null,
        ]);
        if (syncPolicy() !== owner) return getStatus();
        const remote = stable.value;
        state.latestVersion = remote?.latestVersion ?? '';
        state.releaseUrl = remote?.releaseUrl ?? '';
        state.downloadUrls = remote?.downloadUrls ?? [];
        state.lastError = stable.status === 'rejected' ? t('updateCheckFailed', stable.reason?.message || 'network') : null;
        state.prerelease = preview.value ?? null;
        state.prereleaseError = preview.status === 'rejected' ? t('updateCheckFailed', preview.reason?.message || 'network') : null;
        state.checkedAtMs = state.lastError || state.prereleaseError ? 0 : now();
        state.isChecking = false;

        const statusAfter = getStatus();
        if (
          statusAfter.updateAvailable &&
          getUpdateMode() === 'auto' &&
          !state.isUpdating &&
          state.lastAutoAttemptVersion !== statusAfter.latestVersion
        ) {
          state.lastAutoAttemptVersion = statusAfter.latestVersion;
          void applyUpdate({ isAuto: true }).catch(() => {});
        }
        return statusAfter;
      } catch (err) {
        if (syncPolicy() === owner) state.lastError = t('updateCheckFailed', err?.message || 'network');
        return getStatus();
      } finally {
        if (policy === owner) {
          state.isChecking = false;
          state.inFlightCheck = null;
        }
      }
    })();

    return state.inFlightCheck;
  }

  async function applyGitUpdate(previousVersion, isAuto, owner, version) {
    if (isAuto && !isInstalledPluginDir()) {
      return {
        ok: false,
        skipped: true,
        mode: 'git',
        reason: 'dev_repo_auto_disabled',
        previousVersion,
        currentVersion: previousVersion,
        message: t('updateDevRepoSkipped'),
        updatedAtMs: now(),
      };
    }

    const statusRes = await runExecFile('git', ['-C', pluginRoot, 'status', '--porcelain']);
    if (statusRes.stdout.trim().length > 0) {
      const msg = t('updateDirtyWorktree');
      if (!isAuto) state.lastError = msg;
      return {
        ok: false,
        skipped: true,
        mode: 'git',
        reason: 'dirty_worktree',
        previousVersion,
        currentVersion: previousVersion,
        message: msg,
        updatedAtMs: now(),
      };
    }

    const branchRes = await runExecFile('git', ['-C', pluginRoot, 'rev-parse', '--abbrev-ref', 'HEAD']);
    const branch = branchRes.stdout.trim();
    const isAllowedBranch = branch === 'main' || /^release\/[0-9A-Za-z._-]+$/.test(branch);
    if (!isAllowedBranch) {
      const msg = t('updateWrongBranch', branch || 'HEAD');
      if (!isAuto) state.lastError = msg;
      return {
        ok: false,
        skipped: true,
        mode: 'git',
        reason: 'not_on_main_branch',
        branch,
        previousVersion,
        currentVersion: previousVersion,
        message: msg,
        updatedAtMs: now(),
      };
    }

    await runExecFile('git', ['-C', pluginRoot, 'fetch', 'origin', branch, '--tags']);
    // A background fetch can move the remote ref during validation. Pin one immutable commit.
    const fetched = await runExecFile('git', ['-C', pluginRoot, 'rev-parse', '--verify', 'FETCH_HEAD^{commit}']);
    const remoteSha = fetched.stdout?.trim();
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(remoteSha)) throw new Error(t('updatePackageInvalid'));

    let remoteVersion = '';
    try {
      const showRes = await runExecFile('git', ['-C', pluginRoot, 'show', `${remoteSha}:plugin.json`]);
      const parsed = JSON.parse(showRes.stdout || '{}');
      const raw = typeof parsed?.version === 'string' ? parsed.version.trim() : '';
      if (isValidSemver(raw)) remoteVersion = raw.replace(/^v/i, '');
    } catch {
      remoteVersion = '';
    }

    if (remoteVersion && (parseSemverParts(remoteVersion).pre.length || (version && remoteVersion !== version))) {
      throw new Error(t('updatePackageInvalid'));
    }
    if (!remoteVersion || compareSemver(remoteVersion, previousVersion) <= 0) {
      return {
        ok: false,
        skipped: true,
        upToDate: true,
        mode: 'git',
        reason: 'already_up_to_date',
        previousVersion,
        currentVersion: previousVersion,
        remoteVersion: remoteVersion || previousVersion,
        message: t('updateUpToDate', previousVersion),
        updatedAtMs: now(),
      };
    }

    try {
      await runExecFile('git', ['-C', pluginRoot, 'merge-base', '--is-ancestor', 'HEAD', remoteSha]);
    } catch {
      const msg = t('updateDiverged');
      if (!isAuto) state.lastError = msg;
      return {
        ok: false,
        skipped: true,
        mode: 'git',
        reason: 'diverged_worktree',
        previousVersion,
        currentVersion: previousVersion,
        message: msg,
        updatedAtMs: now(),
      };
    }

    if (syncPolicy() !== owner || previousVersion !== readInstalledVersion()) throw new Error(t('updatePackageInvalid'));
    await runExecFile('git', ['-C', pluginRoot, 'merge', '--ff-only', remoteSha]);
    await verifyCoreJsSyntax(pluginRoot);
    const currentVersion = readInstalledVersion();
    const result = {
      ok: true,
      mode: 'git',
      previousVersion,
      currentVersion,
      restarting: true,
      message: t('updateAppliedRestart', currentVersion),
      updatedAtMs: now(),
    };
    onRestart();
    return result;
  }

  async function applyArchiveUpdate(previousVersion, isAuto, owner, preview, version) {
    if (isAuto && !isInstalledPluginDir()) {
      return {
        ok: false,
        skipped: true,
        mode: 'archive',
        reason: 'dev_repo_auto_disabled',
        previousVersion,
        currentVersion: previousVersion,
        message: t('updateDevRepoSkipped'),
        updatedAtMs: now(),
      };
    }

    if (!preview && (!state.latestVersion || compareSemver(state.latestVersion, previousVersion) <= 0)) {
      await checkForUpdate({ force: true });
    }
    const candidate = preview ? state.prerelease : state;
    const targetVersion = candidate?.latestVersion || '';
    function assertCurrent() {
      const current = preview ? state.prerelease : state;
      if (syncPolicy() !== owner || current?.latestVersion !== targetVersion ||
          (version && targetVersion !== version) || previousVersion !== readInstalledVersion()) {
        throw new Error(t('updatePackageInvalid'));
      }
    }
    assertCurrent();
    if (!isValidSemver(targetVersion) || compareSemver(targetVersion, previousVersion) <= 0) {
      return {
        ok: false,
        skipped: true,
        upToDate: true,
        mode: 'archive',
        reason: 'already_up_to_date',
        previousVersion,
        currentVersion: previousVersion,
        remoteVersion: targetVersion || previousVersion,
        message: t('updateUpToDate', previousVersion),
        updatedAtMs: now(),
      };
    }

    const candidates = candidate.downloadUrls.filter(isTrustedHttpsUrl);
    if (!candidates.length) throw new Error(t('updateDownloadFailed', 'no trusted download URL'));

    let lastErr;
    for (const url of candidates) {
      assertCurrent();
      const stagingDir = join(dataDir, `.update-staging-${now()}`);
      const extractDir = join(stagingDir, 'extracted');
      const backupDir = join(stagingDir, 'backup');
      try {
        mkdirSync(extractDir, { recursive: true });
        const res = await fetchImpl(url, {
          method: 'GET',
          headers: { 'User-Agent': `agy-archive-manager/${previousVersion}` },
          signal: AbortSignal.timeout(25000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (res.url && !isTrustedHttpsUrl(res.url)) throw new Error(t('updatePackageInvalid'));
        assertCurrent();
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < MIN_ARCHIVE_BYTES || buf.length > MAX_ARCHIVE_BYTES) {
          throw new Error(t('updatePackageInvalid'));
        }
        const kind = detectArchiveKind(buf, url);
        if (kind === 'invalid') throw new Error(t('updatePackageInvalid'));
        const archivePath = join(stagingDir, kind === 'zip' ? 'bundle.zip' : 'bundle.tar.gz');
        writeFileSync(archivePath, buf);

        await extractArchive(archivePath, extractDir, kind);
        const extractedRoot = locateExtractedPluginRoot(extractDir);
        if (
          !extractedRoot ||
          hasAnySymlink(extractedRoot) ||
          !existsSync(join(extractedRoot, 'sidecars', 'archive_manager', 'server.mjs')) ||
          !existsSync(join(extractedRoot, 'sidecars', 'archive_manager', 'server-locale.mjs')) ||
          !existsSync(join(extractedRoot, 'sidecars', 'archive_manager', 'index.html')) ||
          !existsSync(join(extractedRoot, 'sidecars', 'archive_manager', 'sidecar.json'))
        ) {
          throw new Error(t('updatePackageInvalid'));
        }

        const extractedManifest = readJsonSafe(join(extractedRoot, 'plugin.json'));
        if (extractedManifest?.name !== 'archive-manager') {
          throw new Error(t('updatePackageInvalid'));
        }
        const rawVer = typeof extractedManifest?.version === 'string' ? extractedManifest.version.trim() : '';
        const extractedVer = isValidSemver(rawVer) ? rawVer.replace(/^v/i, '') : '';
        if (!extractedVer || compareSemver(extractedVer, previousVersion) <= 0) {
          throw new Error(t('updateDowngradeBlocked', extractedVer || '?', previousVersion));
        }

        if (extractedVer !== targetVersion) throw new Error(t('updatePackageInvalid'));
        validatePackagedHooks(extractedRoot, extractedVer);
        validatePackagedMcp(extractedRoot, extractedVer);
        await verifyCoreJsSyntax(extractedRoot);

        assertCurrent();
        mkdirSync(backupDir, { recursive: true });
        cpSync(pluginRoot, backupDir, { recursive: true, force: true, filter: isProtectedCopyEntry });
        try {
          cpSync(extractedRoot, pluginRoot, { recursive: true, force: true, filter: isProtectedCopyEntry });
          pruneExtraneousFiles(pluginRoot, extractedRoot);
        } catch (copyErr) {
          try {
            cpSync(backupDir, pluginRoot, { recursive: true, force: true, filter: isProtectedCopyEntry });
            pruneExtraneousFiles(pluginRoot, backupDir);
          } catch {}
          throw copyErr;
        }

        const currentVersion = readInstalledVersion();
        const result = {
          ok: true,
          mode: 'archive',
          previousVersion,
          currentVersion,
          restarting: true,
          message: t('updateAppliedRestart', currentVersion),
          updatedAtMs: now(),
        };
        onRestart();
        return result;
      } catch (err) {
        lastErr = err;
      } finally {
        try { rmSync(stagingDir, { recursive: true, force: true }); } catch {}
      }
    }
    throw lastErr || new Error(t('updateDownloadFailed', 'unknown'));
  }

  async function applyUpdate({ isAuto = false, channel = 'stable', version, confirmed = false } = {}) {
    const owner = syncPolicy();
    const preview = channel === 'prerelease';
    if ((!preview && channel !== 'stable') || (preview && (isAuto || confirmed !== true ||
        getInstallMode() === 'git' || !owner.subscribed || owner.mode === 'off' ||
        !state.prerelease || !version || version !== state.prerelease.latestVersion ||
        compareSemver(version, readInstalledVersion()) <= 0))) {
      return { ok: false, skipped: true, reason: 'invalid_candidate', message: t('updateCandidateExpired') };
    }
    const target = version ?? (state.latestVersion || undefined);
    if (state.inFlightUpdate) {
      // Only callers requesting the same release under the same policy may share its result.
      const active = state.inFlightTarget;
      if (active.owner === owner && active.channel === channel && active.target === target) return state.inFlightUpdate;
      return { ok: false, skipped: true, reason: 'update_in_progress', message: t('updateInProgress') };
    }

    state.inFlightTarget = { owner, channel, target };
    state.inFlightUpdate = (async () => {
      state.isUpdating = true;
      state.lastError = null;
      const previousVersion = readInstalledVersion();
      const hasGit = existsSync(join(pluginRoot, '.git'));
      try {
        const result = hasGit
          ? await applyGitUpdate(previousVersion, isAuto, owner, version ?? (state.latestVersion || undefined))
          : await applyArchiveUpdate(previousVersion, isAuto, owner, preview, version);
        state.lastUpdateResult = result;
        return result;
      } catch (err) {
        const message = t('updateDownloadFailed', err?.message || 'unknown');
        state.lastError = message;
        const result = {
          ok: false,
          mode: hasGit ? 'git' : 'archive',
          previousVersion,
          currentVersion: readInstalledVersion(),
          message,
          updatedAtMs: now(),
        };
        state.lastUpdateResult = result;
        return result;
      } finally {
        state.isUpdating = false;
        state.inFlightTarget = null;
        state.inFlightUpdate = null;
      }
    })();

    return state.inFlightUpdate;
  }

  return {
    readInstalledVersion,
    syncPolicy,
    getInstallMode,
    getStatus,
    checkForUpdate,
    applyUpdate,
  };
}
