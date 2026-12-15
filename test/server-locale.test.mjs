import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import * as locale from '../sidecars/archive_manager/server-locale.mjs';
import { handoffMessages } from '../sidecars/archive_manager/handoff-locale.mjs';

test('regional locale resolution interoperates with Chinese scripts and stored base languages', () => {
  for (const [input, expected] of [
    ['en-US', 'en'], ['zh-HK', 'zh-TW'], ['zh-Hans-TW', 'zh-CN'], ['zh-Hant-CN', 'zh-TW'],
    ['ja-JP', 'ja'], ['ko-KR', 'ko'], ['  ko-kr  ', 'ko'], ['fr-FR', 'en'],
    [undefined, 'zh-CN'], ['bad_locale', 'zh-CN'],
  ]) {
    assert.equal(locale.resolveLanguage(input), expected);
  }
  assert.equal(locale.isSupportedLanguage('ko-KR'), false);
  assert.equal(locale.isSupportedLanguage('ko'), true);
});

test('bound translators render localized messages and reject prototype names', () => {
  const translate = locale.createTranslator('ko-KR');
  assert.equal(translate('sidebarArchivedCount', 4), '보관된 세션 4개');
  assert.equal(locale.createTranslator('en-US')('exportUser'), 'User');
  for (const key of ['constructor', 'toString', '__proto__', 'missing:test']) {
    assert.equal(translate(key), undefined);
    assert.equal(locale.t(key), undefined);
    assert.equal(locale.translateForLocale('zh-HK', key), undefined);
  }
});

test('a missing localized entry falls back to the Simplified Chinese dictionary', () => {
  const source = readFileSync(new URL('../sidecars/archive_manager/server-locale.mjs', import.meta.url), 'utf8');
  const script = source.replace(/^import [^\r\n]+$/gm, '').replace(/^export /gm, '');
  const translate = runInNewContext(script + "\ndelete messages.ko.exportUser; createTranslator('ko-KR');", {
    AsyncLocalStorage, handoffMessages,
  });
  assert.equal(translate('exportUser'), '用户');
  assert.equal(translate('exportAssistant'), '어시스턴트');
});

test('request and background locale contexts stay separate across awaited work', async () => {
  const background = locale.runWithLocale('ja-JP', async () => {
    const translate = locale.createTranslator();
    await Promise.resolve();
    return [locale.getRequestLanguage(), locale.t('exportUser'), translate('exportAssistant')];
  });
  const request = locale.withRequestLocale(async () => {
    await Promise.resolve();
    return [locale.getRequestLanguage(), locale.t('exportUser'), locale.t('exportAssistant')];
  })({ locale: 'ko-KR' });
  assert.deepEqual(await Promise.all([background, request]), [
    ['ja', 'ユーザー', 'アシスタント'],
    ['ko', '사용자', '어시스턴트'],
  ]);
  assert.equal(locale.getRequestLanguage(), 'zh-CN');
});

test('handoff and context reminder templates resolve in each runtime language', () => {
  const descriptions = new Set();
  for (const language of ['zh-CN', 'en', 'zh-TW', 'ja', 'ko']) {
    const translate = locale.createTranslator(language);
    assert.match(translate('handoffHeaderCross', 'Old', 'New'), /Old/);
    assert.match(translate('handoffHeaderCross', 'Old', 'New'), /New/);
    assert.match(translate('ctxGuardBanner', 'critical', '90%', 'Advice'), /90%/);
    assert.equal(typeof translate('invalidDefaultModel'), 'string');
    descriptions.add(translate('ctxGuardContinueLink'));
  }
  assert.equal(descriptions.size, 5);
});

test('export and fork templates have matching types and arities in every server locale', () => {
  const languages = ['zh-CN', 'en', 'zh-TW', 'ja', 'ko'];
  const shape = dictionary => Object.entries(dictionary).map(([key, value]) =>
    [key, typeof value, typeof value === 'function' ? value.length : null]).sort(([left], [right]) => left.localeCompare(right));
  const reference = shape(handoffMessages['zh-CN']);
  for (const language of languages) {
    assert.deepEqual(shape(handoffMessages[language]), reference);
    const translate = locale.createTranslator(language);
    assert.match(translate('exportBatchTruncated', 100, 104), /104/);
    assert.match(translate('exportBatchLimit', 100), /100/);
    assert.match(translate('handoffHeaderForkCross', 'Old', 'New', 'Turn X'), /Turn X/);
    assert.equal(typeof translate('exportBatchIndexTitle'), 'string');
  }
});

test('AI history preference validation has its own message in every server locale', () => {
  const languages = ['zh-CN', 'en', 'zh-TW', 'ja', 'ko'];
  const messages = languages.map(language => locale.createTranslator(language)('invalidAiHistoryOptions'));
  assert.ok(messages.every(message => typeof message === 'string' && message.trim()));
  assert.equal(new Set(messages).size, languages.length);
});

test('update, bookmark and search errors have distinct translations in all five languages', () => {
  const languages = ['zh-CN', 'en', 'zh-TW', 'ja', 'ko'];
  for (const key of ['updateCandidateExpired', 'updateInProgress', 'invalidSearchDate', 'invalidSearchRange',
    'bookmarkUnavailable', 'bookmarkInvalid', 'bookmarkTooLarge']) {
    const messages = languages.map(language => locale.createTranslator(language)(key));
    assert.ok(messages.every(message => message && message !== key), key);
    assert.equal(new Set(messages).size, languages.length, key);
  }
});
