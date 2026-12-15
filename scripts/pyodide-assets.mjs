// Puts the Python runtime and packages the app serves into public/pyodide/: the runtime
// from the pyodide npm package, the wheels from Pyodide's CDN, checked against the hashes
// of its lock file. Runs before dev, build and test; files that are there are kept.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const PACKAGES = ['python-sat']; // and what they depend on
const RUNTIME = ['pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];

const source = new URL('../node_modules/pyodide/', import.meta.url);
const target = new URL('../public/pyodide/', import.meta.url);
const read = async url => JSON.parse(await readFile(url, 'utf8'));

await mkdir(target, { recursive: true });
for (const file of RUNTIME) await copyFile(new URL(file, source), new URL(file, target));

const { version } = await read(new URL('package.json', source));
const { packages } = await read(new URL('pyodide-lock.json', source));
const wanted = new Set(PACKAGES);
for (const name of wanted) packages[name].depends.forEach(dependency => wanted.add(dependency));

for (const name of wanted) {
  const { file_name: file, sha256 } = packages[name];
  const path = new URL(file, target);
  const matches = data => createHash('sha256').update(data).digest('hex') === sha256;
  if (await readFile(path).then(matches, () => false)) continue;
  const response = await fetch(`https://cdn.jsdelivr.net/pyodide/v${version}/full/${file}`);
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  if (!matches(data)) throw new Error(`${file}: wrong checksum`);
  await writeFile(path, data);
  console.log(`fetched ${file}`);
}
