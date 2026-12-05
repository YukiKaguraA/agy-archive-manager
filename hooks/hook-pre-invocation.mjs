import { runHook } from './run-hook.mjs';

await runHook(async payload => {
  const { evaluateContextGuard } = await import('../sidecars/archive_manager/context-guard.mjs');
  const result = await evaluateContextGuard({ payload });
  if (!result.emit) return {};
  // Antigravity ScrubInternalFields panics on map<string, string> metadata values,
  // so deliver context reminders via systemMessage text without metadata.
  const text = [result.userMarkdown, result.systemMessage].filter(Boolean).join('\n\n');
  if (!text) return {};
  return { injectSteps: [{ systemMessage: { systemMessage: text } }] };
});
