import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync, crc32 } from 'node:zlib';
import { FeatureModel } from '../js/model/featureModel.js';
import { modelRevision } from '../js/model/revision.js';
import { childPath, ROOT_PATH } from '../js/model/paths.js';
import { ViewState } from '../js/state/viewState.js';
import { ProjectStore, MAX_CLOSED } from '../js/storage/projectStore.js';
import { createLocks } from '../js/storage/locks.js';
import { STORES } from '../js/storage/database.js';
import { createSettings } from '../js/storage/settings.js';
import { Autosave } from '../js/storage/autosave.js';
import { createZip, readZip } from '../js/io/zip.js';
import { projectEntries, readProject } from '../js/io/projectArchive.js';

const data = () => ({ features: { name: 'R', type: 'mandatory', children: [{ name: 'A', type: 'optional' }] }, constraints: ["'A'"] });

// The database's interface over Maps
function memoryDatabase() {
  const stores = Object.fromEntries(Object.keys(STORES).map(name => [name, new Map()]));
  const keyOf = (name, value) => JSON.stringify(Array.isArray(STORES[name]) ? STORES[name].map(k => value[k]) : value[STORES[name]]);
  const tx = {
    get: async (name, key) => stores[name].get(JSON.stringify(key)),
    getAll: async name => [...stores[name].values()],
    put: async (name, value) => { stores[name].set(keyOf(name, value), value); },
    delete: async (name, key) => { stores[name].delete(JSON.stringify(key)); }
  };
  return { run: (mode, task) => task(tx) };
}

test('the revision follows what derived files depend on, not meta or analysis marks', () => {
  const model = new FeatureModel(data());
  const revision = () => modelRevision(model.toJSON());
  const first = revision();
  model.setMeta({ author: 'x' });
  model.root.children[0].attr = ['dead'];
  assert.equal(revision(), first);
  model.rename(childPath(ROOT_PATH, 'A'), 'B');
  assert.notEqual(revision(), first);
  model.rename(childPath(ROOT_PATH, 'B'), 'A');
  assert.equal(revision(), first, 'undoing an edit makes files fresh again');
  model.setType(childPath(ROOT_PATH, 'A'), 'mandatory');
  assert.notEqual(revision(), first);
});

test('view state survives the trip through plain data', () => {
  const view = new ViewState();
  view.collapsed.add('a');
  view.hidden.set('b', [[0, 1]]);
  view.elided.add('c');
  assert.deepEqual(ViewState.fromData(JSON.parse(JSON.stringify(view.toData()))), view);
});

const project = (id, holder, updatedAt, name = id) => ({ id, holder, name, model: data(), updatedAt });

test('only the page that claimed a project last may save it', async () => {
  const store = new ProjectStore(memoryDatabase());
  await store.add(project('p', 'first', 1), [{ path: 'a.uvl', kind: 'uvl', data: 'x', revision: 'r' }]);
  assert.equal(await store.save(project('p', 'first', 2)), true);
  assert.equal((await store.claim('p', 'second')).holder, 'second');
  assert.equal(await store.save(project('p', 'first', 3)), false);
  assert.equal(await store.save(project('p', 'second', 4)), true);
  assert.equal((await store.files('p')).length, 1);
  await store.remove('p');
  assert.equal(await store.claim('p', 'second'), null);
  assert.deepEqual(await store.files('p'), []);
  assert.equal(await store.save(project('p', 'second', 5)), false);
  assert.equal(await store.putFile('p', { path: 'b', kind: 'uvl', data: 'x', revision: 'r' }), false);
  assert.throws(() => store.putFile('p', { path: 'a', kind: 'uvl', data: 'x' }), /revision/);
});

test('tidying keeps open projects and the newest closed ones, one per content', async () => {
  const store = new ProjectStore(memoryDatabase());
  for (let i = 0; i < MAX_CLOSED + 2; i++) await store.add(project(`p${i}`, 'h', i + 10));
  await store.add(project('copy', 'h', 1, 'p5')); // same content as p5, older
  await store.add(project('mine', 'h', 0));
  await store.tidy(new Set(['mine']));
  const list = await store.list(new Set(['mine']));
  assert.equal(list.filter(e => !e.open).length, MAX_CLOSED);
  assert.deepEqual(list.filter(e => ['p0', 'p1', 'copy'].includes(e.id)), []);
  assert.deepEqual(list.filter(e => e.open).map(e => e.id), ['mine']);
});

test('without the Web Locks API a page knows its own projects', async () => {
  const locks = createLocks(undefined);
  const release = await locks.hold('a');
  assert.deepEqual([...await locks.held()], ['a']);
  release();
  assert.deepEqual([...await locks.held()], []);
});

test('autosave bundles changes and reports a refused write', async () => {
  let writes = 0, refused = 0, allowed = true;
  const autosave = new Autosave({ write: async () => { writes++; return allowed; }, onRefused: () => refused++ });
  autosave.schedule(1000);
  autosave.schedule(1000);
  assert(autosave.pending);
  await autosave.flush();
  assert.equal(writes, 1);
  assert(!autosave.pending);
  allowed = false;
  autosave.schedule(1000);
  await autosave.flush();
  assert.equal(refused, 1);
  assert(autosave.pending, 'what was refused is not stored');
});

test('settings survive a broken or missing storage', () => {
  const broken = { getItem: () => '{', setItem: () => { throw new Error('full'); } };
  const settings = createSettings(broken);
  assert.equal(settings.get('theme', 'x'), 'x');
  settings.set('theme', 'nge');
  assert.equal(settings.get('theme'), 'nge');
  assert.equal(createSettings(null).get('theme'), null);
});

test('the project archive separates stale files and keeps paths inside it', async () => {
  const model = data();
  const revision = modelRevision(data());
  const { entries } = projectEntries({ name: '../my/model', model, files: [
    { path: 'samples/t2.csv', kind: 'sample', data: 'A;B', revision },
    { path: '../../old.nnf', kind: 'ddnnf', data: 'nnf '.repeat(100), revision: 'earlier' }
  ] });
  assert.deepEqual(entries.map(e => e.path), [
    'project.json', 'model/.._my_model.xml', 'model/.._my_model.json', 'files/samples/t2.csv', 'stale/old.nnf'
  ]);
  const manifest = JSON.parse(entries[0].data);
  assert.deepEqual(manifest.files.map(f => f.stale), [false, true]);

  // read the archive back through its central directory
  const bytes = Buffer.from(await (await createZip(entries)).arrayBuffer());
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  let at = bytes.readUInt32LE(end + 16);
  for (const entry of entries) {
    assert.equal(bytes.readUInt32LE(at), 0x02014b50);
    const method = bytes.readUInt16LE(at + 10), size = bytes.readUInt32LE(at + 20), local = bytes.readUInt32LE(at + 42);
    const nameLength = bytes.readUInt16LE(at + 28);
    assert.equal(bytes.toString('utf8', at + 46, at + 46 + nameLength), entry.path);
    const body = bytes.subarray(local + 30 + nameLength, local + 30 + nameLength + size);
    assert.equal((method === 8 ? inflateRawSync(body) : body).toString('utf8'), entry.data);
    assert.equal(crc32(Buffer.from(entry.data)), bytes.readUInt32LE(at + 16));
    at += 46 + nameLength;
  }
});

test('an exported project is read back, stale files staying stale', async () => {
  const model = data();
  const view = { collapsed: ['root'], hidden: [], elided: [] };
  const revision = modelRevision(data());
  const files = [
    { path: 'samples/t2.csv', kind: 'sample', data: new Blob(['A;B']), revision },
    { path: 'old.nnf', kind: 'ddnnf', data: new Blob(['nnf '.repeat(100)]), revision: 'earlier' }
  ];
  const zip = await createZip(projectEntries({ name: 'demo', model, view, files }).entries);
  const project = readProject(await readZip(zip));
  assert.equal(project.name, 'demo');
  assert.deepEqual(project.model, model);
  assert.deepEqual(project.view, view);
  assert.equal(modelRevision(project.model), revision);
  assert.deepEqual(project.files.map(f => [f.path, f.kind, f.revision]), files.map(f => [f.path, f.kind, f.revision]));
  assert.equal(await project.files[1].data.text(), 'nnf '.repeat(100));
});

test('a damaged or foreign ZIP is refused with a message', async () => {
  const zip = new Uint8Array(await (await createZip([{ path: 'a.txt', data: 'hello' }])).arrayBuffer());
  await assert.rejects(readZip(new Blob(['PK nonsense'])), /damaged/);
  await assert.rejects(readZip(new Blob([zip.subarray(0, zip.length - 30)])), /damaged/);
  const flipped = zip.slice();
  flipped[30 + 'a.txt'.length] ^= 1; // the content no longer matches its checksum
  await assert.rejects(readZip(new Blob([flipped])), /damaged/);
  assert.throws(() => readProject([{ path: 'a.txt', data: new Uint8Array() }]), /not a project/);
});
