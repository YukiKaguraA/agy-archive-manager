const INPUT_TIMEOUT_MS = 1200;
const MAX_INPUT_BYTES = 1024 * 1024;

function readInput() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    const input = process.stdin;
    const timer = setTimeout(() => fail('stdin timed out'), INPUT_TIMEOUT_MS);

    function cleanup() {
      clearTimeout(timer);
      input.off('data', receive);
      input.off('end', finish);
      input.off('error', inputError);
    }

    function fail(message) {
      cleanup();
      input.destroy();
      reject(new Error(message));
    }

    function receive(chunk) {
      bytes += chunk.length;
      if (bytes > MAX_INPUT_BYTES) return fail('stdin exceeds the size limit');
      chunks.push(chunk);
    }

    function inputError() { fail('stdin could not be read'); }

    function finish() {
      cleanup();
      try {
        const payload = JSON.parse(Buffer.concat(chunks, bytes).toString('utf8'));
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error();
        resolve(payload);
      } catch {
        reject(new Error('invalid JSON object on stdin'));
      }
    }

    input.on('data', receive);
    input.once('end', finish);
    input.once('error', inputError);
  });
}

export async function runHook(handler) {
  let output = {};
  let payload;
  try {
    payload = await readInput();
  } catch (error) {
    process.stderr.write(`Archive Manager context guard: ${error.message}.\n`);
  }
  if (payload) {
    try {
      output = await handler(payload);
    } catch {
      process.stderr.write('Archive Manager context guard: hook could not complete.\n');
    }
  }
  process.stdout.write(`${JSON.stringify(output)}\n`);
}
