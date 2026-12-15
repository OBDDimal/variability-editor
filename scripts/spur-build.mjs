// Builds SPUR, the model counter in vendor/spur (a git submodule), as WebAssembly into
// vendor/spur/dist/ with its `make js`. Runs before dev, build and test. Needs Emscripten;
// without it an earlier build is kept.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const spur = fileURLToPath(new URL('../vendor/spur/', import.meta.url));
const fail = message => {
  console.error(message);
  process.exit(1);
};

if (!existsSync(`${spur}Makefile`)) fail('vendor/spur is empty: run "git submodule update --init"');
if (spawnSync('emcc', ['--version']).status === 0) {
  const { status } = spawnSync('make', ['-C', spur, '--no-print-directory', 'js'], { stdio: ['ignore', 'ignore', 'inherit'] });
  if (status !== 0) fail('Building SPUR failed');
} else if (!existsSync(`${spur}dist/spur-core.wasm`)) {
  fail('SPUR has to be built, which needs Emscripten (emcc) on the PATH');
}
