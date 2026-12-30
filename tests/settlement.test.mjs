import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('settlement replay and concurrent delivery (Python standard library)', () => {
  execFileSync('python3', ['-I', '-B', fileURLToPath(new URL('../examples/settlement.py', import.meta.url))],
    { stdio: 'inherit', timeout: 30000 });
});
