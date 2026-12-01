import { runHook } from './run-hook.mjs';

await runHook(async payload => {
  const { recordStopTelemetry } = await import('../sidecars/archive_manager/context-guard.mjs');
  await recordStopTelemetry({ payload });
  return {};
});
