import { runHook } from './run-hook.mjs';

await runHook(async payload => {
  const { evaluateContextGuard } = await import('../sidecars/archive_manager/context-guard.mjs');
  const result = await evaluateContextGuard({ payload });
  if (!result.emit) return {};
  const systemMessage = { systemMessage: result.systemMessage };
  if (result.userMarkdown) systemMessage.metadata = { user_markdown: result.userMarkdown };
  return { injectSteps: [{ systemMessage }] };
});
