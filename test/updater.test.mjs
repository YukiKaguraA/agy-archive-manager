import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import {
  compareSemver,
  createPluginUpdater,
  isTrustedHttpsUrl,
  isValidSemver,
} from '../sidecars/archive_manager/plugin-updater.mjs';

const tempRoots = [];
after(() => {
  for (const dir of tempRoots) rmSync(dir, { recursive: true, force: true });
});

function makeSandbox(version = '2.3.4', { withGit = false, underInstalledDir = false } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'am-updater-'));
  tempRoots.push(base);
  const pluginRoot = underInstalledDir
    ? join(base, '.gemini', 'config', 'plugins', 'archive-manager')
    : join(base, 'repo');
  const dataDir = join(base, 'data');
  mkdirSync(join(pluginRoot, 'sidecars', 'archive_manager'), { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(pluginRoot, 'plugin.json'), JSON.stringify({ name: 'archive-manager', version }));
  writeFileSync(join(pluginRoot, 'sidecars', 'archive_manager', 'sidecar.json'), '{}');
  writeFileSync(join(pluginRoot, 'sidecars', 'archive_manager', 'server.mjs'), 'export const v = 1;\n');
  writeFileSync(join(pluginRoot, 'sidecars', 'archive_manager', 'server-locale.mjs'), 'export const l = 1;\n');
  writeFileSync(join(pluginRoot, 'sidecars', 'archive_manager', 'index.html'), '<html></html>');
  if (withGit) mkdirSync(join(pluginRoot, '.git'));
  return { base, pluginRoot, dataDir };
}

test('compareSemver, isValidSemver, and URL trust filter handle edge cases strictly', () => {
  assert.equal(isValidSemver('v2.3.4'), true);
  assert.equal(isValidSemver('2.5.0-beta.1'), true);
  assert.equal(isValidSemver('2.4'), false);
  assert.ok(compareSemver('2.5.0', '2.3.4') > 0);
  assert.ok(compareSemver('2.3.1', '2.3.4') < 0);
  assert.ok(compareSemver('2.5.0', '2.5.0-rc.1') > 0);
  assert.equal(isValidSemver('2.4.1-rc1'), true);
  assert.ok(compareSemver('2.4.1-rc1', '2.4.0') > 0);
  assert.ok(compareSemver('2.4.1', '2.4.1-rc1') > 0);
  assert.equal(isTrustedHttpsUrl('https://github.com/YukiKaguraA/agy-archive-manager/releases'), true);
  assert.equal(isTrustedHttpsUrl('https://objects.githubusercontent.com/file.tar.gz'), true);
  assert.equal(isTrustedHttpsUrl('http://github.com/insecure'), false);
  assert.equal(isTrustedHttpsUrl('https://evil.example.com/plugin.tar.gz'), false);
});

test('checkForUpdate uses GitHub release and prevents downgrade when local is newer than remote', async () => {
  const { pluginRoot, dataDir } = makeSandbox('2.3.4');
  const updater = createPluginUpdater({
    pluginRoot,
    dataDir,
    fetchImpl: async () => new Response(JSON.stringify({
      tag_name: 'v2.3.1',
      html_url: 'https://github.com/YukiKaguraA/agy-archive-manager/releases/tag/v2.3.1',
      assets: [{ name: 'archive-manager.tar.gz', browser_download_url: 'https://github.com/YukiKaguraA/agy-archive-manager/releases/download/v2.3.1/archive-manager.tar.gz' }],
    }), { status: 200 }),
  });

  const status = await updater.checkForUpdate({ force: true });
  assert.equal(status.currentVersion, '2.3.4');
  assert.equal(status.latestVersion, '2.3.1');
  assert.equal(status.updateAvailable, false);
  assert.equal(status.installMode, 'archive');
});

test('checkForUpdate falls back to raw manifest when releases API fails', async () => {
  const { pluginRoot, dataDir } = makeSandbox('2.3.4');
  let calls = 0;
  const updater = createPluginUpdater({
    pluginRoot,
    dataDir,
    fetchImpl: async (url) => {
      calls++;
      if (url.includes('api.github.com')) return new Response('rate limit', { status: 403 });
      return new Response(JSON.stringify({ name: 'archive-manager', version: '2.5.0' }), { status: 200 });
    },
  });

  const status = await updater.checkForUpdate({ force: true });
  assert.equal(calls, 2);
  assert.equal(status.latestVersion, '2.5.0');
  assert.equal(status.updateAvailable, true);
});

test('git update channel enforces dev-repo isolation, clean tree, main branch, and ff-only merge of the checked ref', async () => {
  const devBox = makeSandbox('2.3.4', { withGit: true, underInstalledDir: false });
  const devUpdater = createPluginUpdater({
    pluginRoot: devBox.pluginRoot,
    dataDir: devBox.dataDir,
    runExecFile: async () => { throw new Error('should not run git on auto in dev repo'); },
  });
  const autoSkipped = await devUpdater.applyUpdate({ isAuto: true });
  assert.equal(autoSkipped.reason, 'dev_repo_auto_disabled');

  const instBox = makeSandbox('2.3.4', { withGit: true, underInstalledDir: true });
  let dirty = ' M plugin.json\n';
  let branch = 'feat/test';
  let restarted = 0;
  let fetchedSha = 'not-a-commit';
  const gitSteps = [];
  const gitUpdater = createPluginUpdater({
    pluginRoot: instBox.pluginRoot,
    dataDir: instBox.dataDir,
    onRestart: () => { restarted++; },
    runExecFile: async (cmd, args) => {
      if (cmd !== 'git') return { stdout: '', stderr: '' };
      if (args.includes('status')) return { stdout: dirty, stderr: '' };
      if (args.includes('--abbrev-ref')) return { stdout: `${branch}\n`, stderr: '' };
      gitSteps.push(args.slice(2));
      if (args.includes('fetch')) return { stdout: '', stderr: '' };
      if (args.includes('rev-parse')) return { stdout: fetchedSha + '\n', stderr: '' };
      if (args.includes('show')) return { stdout: JSON.stringify({ version: '2.5.0' }), stderr: '' };
      if (args.includes('merge-base')) return { stdout: '', stderr: '' };
      if (args.includes('merge')) {
        assert.ok(args.includes('--ff-only'));
        writeFileSync(join(instBox.pluginRoot, 'plugin.json'), JSON.stringify({ name: 'archive-manager', version: '2.5.0' }));
        return { stdout: 'Fast-forward', stderr: '' };
      }
      return { stdout: '', stderr: '' };
    },
  });

  assert.equal((await gitUpdater.applyUpdate()).reason, 'dirty_worktree');
  dirty = '';
  assert.equal((await gitUpdater.applyUpdate()).reason, 'not_on_main_branch');
  branch = 'main';
  assert.equal((await gitUpdater.applyUpdate()).ok, false);
  assert.equal(gitSteps.some(args => args.includes('merge')), false);
  gitSteps.length = 0;
  fetchedSha = 'c'.repeat(40);
  const updated = await gitUpdater.applyUpdate();
  assert.deepEqual(gitSteps, [
    ['fetch', 'origin', 'main', '--tags'],
    ['rev-parse', '--verify', 'FETCH_HEAD^{commit}'],
    ['show', fetchedSha + ':plugin.json'],
    ['merge-base', '--is-ancestor', 'HEAD', fetchedSha],
    ['merge', '--ff-only', fetchedSha],
  ]);
  assert.equal(updated.ok, true);
  assert.equal(updated.currentVersion, '2.5.0');
  assert.equal(restarted, 1);
});

function makeArchiveUpdater({
  omitHookFile = false, brokenImport = false, omitHooks = false, omitMcp = [], version = '2.5.0',
} = {}) {
  const { base, pluginRoot, dataDir } = makeSandbox('2.3.4');
  writeFileSync(join(pluginRoot, 'legacy-obsolete.txt'), 'remove me');

  const pkgDir = join(base, 'pkg');
  mkdirSync(join(pkgDir, 'sidecars', 'archive_manager'), { recursive: true });
  writeFileSync(join(pkgDir, 'plugin.json'), JSON.stringify({ name: 'archive-manager', version }));
  writeFileSync(join(pkgDir, 'sidecars', 'archive_manager', 'sidecar.json'), '{}');
  writeFileSync(join(pkgDir, 'sidecars', 'archive_manager', 'server.mjs'),
    brokenImport ? "import './models-service.mjs';\n" : 'export const v = 2;\n');
  writeFileSync(join(pkgDir, 'sidecars', 'archive_manager', 'server-locale.mjs'), 'export const l = 2;\n');
  writeFileSync(join(pkgDir, 'sidecars', 'archive_manager', 'index.html'), '<html>new</html>');
  const hookManifest = {
    'archive-manager-context-guard': {
      PreInvocation: [{ type: 'command', command: 'node hooks/hook-pre-invocation.mjs', timeout: 5 }],
      Stop: [{ type: 'command', command: 'node hooks/hook-stop.mjs', timeout: 5 }],
    },
  };
  if (!omitHooks) {
    mkdirSync(join(pkgDir, 'hooks'));
    writeFileSync(join(pkgDir, 'hooks.json'), JSON.stringify(hookManifest));
    writeFileSync(join(pkgDir, 'hooks', 'hook-pre-invocation.mjs'), 'export const pre = true;\n');
    if (!omitHookFile) writeFileSync(join(pkgDir, 'hooks', 'hook-stop.mjs'), 'export const stop = true;\n');
    writeFileSync(join(pkgDir, 'hooks', 'run-hook.mjs'), 'export const runHook = true;\n');
    writeFileSync(join(pkgDir, 'sidecars', 'archive_manager', 'context-guard.mjs'), 'export const guard = true;\n');
    writeFileSync(join(pkgDir, 'sidecars', 'archive_manager', 'transcript-tail.mjs'), 'export const tail = true;\n');
  }
  const mcpBundle = {
    'mcp_config.json': JSON.stringify({ mcpServers: {
      history: { command: 'node', args: ['${PLUGIN_ROOT}/sidecars/archive_manager/history-mcp.mjs'] },
    } }),
    'sidecars/archive_manager/history-mcp.mjs': 'export const mcp = true;\n',
    'sidecars/archive_manager/history-query.mjs': 'export const query = true;\n',
  };
  for (const [file, contents] of Object.entries(mcpBundle)) {
    if (!omitMcp.includes(file)) writeFileSync(join(pkgDir, file), contents);
  }
  writeFileSync(join(pkgDir, 'README.md'), Array.from({ length: 80 }, (_, i) => `Release note line ${i}: ${Math.sin(i).toFixed(8)}`).join('\n'));
  const tarFile = join(base, 'archive-manager.tar.gz');
  execFileSync('tar', ['-czf', tarFile, '-C', pkgDir, '.']);
  const tarBuf = readFileSync(tarFile);

  let restarted = 0;
  const updater = createPluginUpdater({
    pluginRoot,
    dataDir,
    onRestart: () => { restarted++; },
    fetchImpl: async (url) => {
      if (url.includes('api.github.com')) {
        return new Response(JSON.stringify({
          tag_name: 'v' + version,
          assets: [{ name: 'archive-manager.tar.gz', browser_download_url: 'https://github.com/YukiKaguraA/agy-archive-manager/releases/download/v' + version + '/archive-manager.tar.gz' }],
        }), { status: 200 });
      }
      return new Response(tarBuf, { status: 200 });
    },
  });

  return { pluginRoot, updater, dataDir, tarBuf, hookManifest, restartCount: () => restarted };
}

test('archive update channel installs hooks, prunes obsolete files, and triggers restart', async () => {
  const { pluginRoot, updater, hookManifest, restartCount } = makeArchiveUpdater();
  const result = await updater.applyUpdate();
  assert.equal(result.ok, true, result.message);
  assert.equal(result.mode, 'archive');
  assert.equal(result.currentVersion, '2.5.0');
  assert.equal(restartCount(), 1);
  assert.equal(existsSync(join(pluginRoot, 'legacy-obsolete.txt')), false);
  assert.equal(readFileSync(join(pluginRoot, 'sidecars', 'archive_manager', 'index.html'), 'utf8'), '<html>new</html>');
  assert.deepEqual(JSON.parse(readFileSync(join(pluginRoot, 'hooks.json'), 'utf8')), hookManifest);
  assert.equal(readFileSync(join(pluginRoot, 'hooks', 'hook-pre-invocation.mjs'), 'utf8'), 'export const pre = true;\n');
  assert.equal(readFileSync(join(pluginRoot, 'hooks', 'hook-stop.mjs'), 'utf8'), 'export const stop = true;\n');
  assert.equal(readFileSync(join(pluginRoot, 'sidecars', 'archive_manager', 'history-mcp.mjs'), 'utf8'), 'export const mcp = true;\n');
  assert.equal(JSON.parse(readFileSync(join(pluginRoot, 'mcp_config.json'), 'utf8')).mcpServers.history.command, 'node');
});

test('archive update with a missing registered hook preserves the installed plugin', async () => {
  const { pluginRoot, updater, restartCount } = makeArchiveUpdater({ omitHookFile: true });
  const result = await updater.applyUpdate();
  assert.equal(result.ok, false);
  assert.equal(result.currentVersion, '2.3.4');
  assert.equal(restartCount(), 0);
  assert.equal(existsSync(join(pluginRoot, 'legacy-obsolete.txt')), true);
  assert.equal(existsSync(join(pluginRoot, 'hooks.json')), false);
});

test('an archive with a missing runtime import preserves the installed plugin', async () => {
  const { pluginRoot, updater, restartCount } = makeArchiveUpdater({ brokenImport: true });
  const result = await updater.applyUpdate();
  assert.equal(result.ok, false);
  assert.equal(result.currentVersion, '2.3.4');
  assert.equal(restartCount(), 0);
  assert.equal(existsSync(join(pluginRoot, 'legacy-obsolete.txt')), true);
});

test('upgrades from 2.4.2-rc1 onward reject an archive that omits the entire hooks bundle', async () => {
  for (const version of ['2.4.2-rc1', '2.4.2', '2.5.0']) {
    const { pluginRoot, updater, restartCount } = makeArchiveUpdater({ version, omitHooks: true });
    const result = await updater.applyUpdate();
    assert.equal(result.ok, false, version);
    assert.equal(result.currentVersion, '2.3.4');
    assert.equal(restartCount(), 0);
    assert.equal(existsSync(join(pluginRoot, 'legacy-obsolete.txt')), true);
  }
  const legacy = makeArchiveUpdater({ version: '2.4.1', omitHooks: true });
  const legacyResult = await legacy.updater.applyUpdate();
  assert.equal(legacyResult.ok, true, legacyResult.message);
  assert.equal(legacyResult.currentVersion, '2.4.1');
});

test('MCP assets are required only from 2.4.4-rc1 onward and omissions preserve the installed plugin', async () => {
  const files = ['mcp_config.json', 'sidecars/archive_manager/history-mcp.mjs', 'sidecars/archive_manager/history-query.mjs'];
  for (const [version, file] of [['2.4.4-rc1', files[0]], ['2.4.4', files[1]], ['2.5.0', files[2]]]) {
    const { pluginRoot, updater, restartCount } = makeArchiveUpdater({ version, omitMcp: [file] });
    const result = await updater.applyUpdate();
    assert.equal(result.ok, false, file);
    assert.equal(result.currentVersion, '2.3.4');
    assert.equal(restartCount(), 0);
    assert.equal(existsSync(join(pluginRoot, 'legacy-obsolete.txt')), true);
  }
  for (const version of ['2.4.2', '2.4.3']) {
    const { updater } = makeArchiveUpdater({ version, omitMcp: files });
    const result = await updater.applyUpdate();
    assert.equal(result.ok, true, result.message);
    assert.equal(result.currentVersion, version);
  }
});

test('RC serial numbers sort numerically without changing ordinary prerelease identifiers', () => {
  const versions = ['2.5.1','2.6.0-rc1','2.6.0-rc2','2.6.0-rc9','2.6.0-rc10','2.6.0','2.6.1'];
  assert.deepEqual([...versions].reverse().sort(compareSemver), versions);
  assert.ok(compareSemver('1.0.0-beta2','1.0.0-beta10') > 0);
});

const previewRelease = version => ({ tag_name: 'v' + version, prerelease: true, draft: false });
const confirmPreview = version => ({ channel: 'prerelease', version, confirmed: true });

test('release channels reject RC leakage and isolate list failures, disabled checks and late replies', async () => {
  let enabled = false, mode = 'manual', failPreview = false, stable = '2.5.1', calls = 0, resume;
  const updater = createPluginUpdater({
    ...makeSandbox('2.6.0-rc1'), getSubscribePrerelease: () => enabled, getUpdateMode: () => mode,
    fetchImpl: async url => {
      calls++;
      if (url.endsWith('/latest')) return Response.json({ tag_name: 'v' + stable });
      if (url.endsWith('plugin.json')) return Response.json({ version: '2.7.0-rc1' });
      if (failPreview) return new Response('', { status: 500 });
      if (resume === true) await new Promise(resolve => { resume = resolve; });
      return Response.json([previewRelease('2.6.0-rc2'), { ...previewRelease('9.0.0-rc1'), draft: true },
        previewRelease('2.6.0-rc10'), { tag_name: 'v2.6.1', prerelease: false }]);
    },
  });
  assert.equal((await updater.checkForUpdate()).prereleaseAvailable, false);
  assert.equal(calls, 1);
  enabled = true;
  let status = await updater.checkForUpdate();
  assert.equal(status.prereleaseVersion, '2.6.0-rc10');
  assert.equal(status.latestVersion, stable);
  assert.equal(status.updateAvailable, false);
  failPreview = true;
  status = await updater.checkForUpdate({ force: true });
  assert.ok(status.prereleaseError);
  assert.equal(status.prereleaseAvailable, false);
  assert.equal(status.latestVersion, stable);
  stable = '2.7.0-rc1';
  enabled = false;
  assert.equal((await updater.checkForUpdate()).latestVersion, '');
  failPreview = false;
  stable = '2.5.1';
  enabled = true;
  resume = true;
  const pending = updater.checkForUpdate();
  await new Promise(resolve => setImmediate(resolve));
  enabled = false;
  assert.equal(updater.getStatus().prereleaseVersion, '');
  resume();
  await pending;
  assert.equal(updater.getStatus().prereleaseAvailable, false);
  const before = calls;
  mode = 'off';
  await updater.checkForUpdate();
  assert.equal(calls, before);
});

test('RC install is explicit, version-locked, archive-only, and never automatic', async () => {
  const version = '2.6.0-rc2';
  const box = makeArchiveUpdater({ version });
  let subscribed = true, downloads = 0, remote = version;
  const options = {
    ...box, getSubscribePrerelease: () => subscribed, getUpdateMode: () => 'auto',
    fetchImpl: async url => {
      if (url.endsWith('/latest')) return Response.json({ tag_name: 'v2.3.4' });
      if (url.includes('api.github.com')) return Response.json([previewRelease(remote)]);
      assert.ok(url.includes('/tags/v' + remote));
      downloads++;
      return new Response(box.tarBuf);
    },
  };
  const gitUpdater = createPluginUpdater({ ...options, ...makeSandbox('2.5.1', { withGit: true }) });
  await gitUpdater.checkForUpdate();
  assert.equal((await gitUpdater.applyUpdate(confirmPreview(version))).ok, false);
  const updater = createPluginUpdater(options);
  assert.equal((await updater.checkForUpdate()).prereleaseAvailable, true);
  for (const patch of [{ confirmed: false }, { version: '2.6.0-rc1' }, { isAuto: true }]) {
    assert.equal((await updater.applyUpdate({ ...confirmPreview(version), ...patch })).ok, false);
  }
  subscribed = false;
  assert.equal((await updater.applyUpdate(confirmPreview(version))).ok, false);
  assert.equal(downloads, 0);
  subscribed = true;
  remote = '2.6.0-rc3';
  await updater.checkForUpdate({ force: true });
  assert.equal((await updater.applyUpdate(confirmPreview(remote))).ok, false);
  assert.equal(updater.readInstalledVersion(), '2.3.4');
  remote = version;
  await updater.checkForUpdate({ force: true });
  assert.equal((await updater.applyUpdate(confirmPreview(version))).ok, true);
  assert.equal(updater.readInstalledVersion(), version);
});

test('RC downloads cannot use a branch or unrelated repository and changing policy cancels a staged install', async () => {
  const version = '2.6.0-rc2';
  const box = makeArchiveUpdater({ version });
  let enabled = true;
  const urls = [];
  const updater = createPluginUpdater({
    ...box, getSubscribePrerelease: () => enabled,
    fetchImpl: async url => {
      if (url.endsWith('/latest')) return Response.json({ tag_name:'v2.3.4' });
      if (url.includes('api.github.com')) return Response.json([{ ...previewRelease(version),
        assets:[{ name:'archive-manager.tar.gz', browser_download_url:'https://github.com/other/repo/releases/download/v2.6.0-rc2/archive-manager.tar.gz' }],
        tarball_url:'https://github.com/YukiKaguraA/agy-archive-manager/archive/refs/heads/main.tar.gz',
      }]);
      urls.push(url);
      enabled = false;
      return new Response(box.tarBuf);
    },
  });
  await updater.checkForUpdate();
  const result = await updater.applyUpdate(confirmPreview(version));
  assert.equal(result.ok, false);
  assert.deepEqual(urls,['https://github.com/YukiKaguraA/agy-archive-manager/archive/refs/tags/v2.6.0-rc2.tar.gz']);
  assert.equal(updater.readInstalledVersion(),'2.3.4');
});

test('a stable install cannot report success from a concurrent RC installation', async () => {
  const version = '2.6.0-rc2';
  const box = makeArchiveUpdater({ version });
  const updater = createPluginUpdater({
    ...box, getSubscribePrerelease: () => true,
    fetchImpl: async url => {
      if (url.endsWith('/latest')) return Response.json({ tag_name: 'v2.5.1' });
      if (url.includes('api.github.com')) return Response.json([previewRelease(version)]);
      return new Response(box.tarBuf);
    },
  });
  await updater.checkForUpdate();
  const [preview, stable] = await Promise.all([updater.applyUpdate(confirmPreview(version)), updater.applyUpdate()]);
  assert.equal(preview.ok, true);
  assert.equal(stable.ok, false);
  assert.equal(stable.reason, 'update_in_progress');
  assert.equal(updater.readInstalledVersion(), version);
});
