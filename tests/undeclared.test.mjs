// A name that is used but neither imported nor declared only fails when the line runs (a missing import once broke
// every spell). The scan uses the parser that ships inside Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('every module only uses names it declares or imports', () => {
  const scan = fileURLToPath(new URL('./undeclared-scan.cjs', import.meta.url));
  const modules = fileURLToPath(new URL('../module', import.meta.url));
  const output = execFileSync(process.execPath, ['--expose-internals', scan, modules], { encoding: 'utf8' });
  assert.match(output, / 0 undeclared/, output);
});
