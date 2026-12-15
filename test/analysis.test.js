import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPyodide } from 'pyodide';
import { ModelAnalysis, analysisResults, analysisData, countingData, readCounting, AUTO_LIMIT, PARTS } from '../js/model/analysis.js';
import { countingSteps } from '../js/model/counting.js';
import * as spur from '../vendor/spur/dist/spur.mjs';
import { FeatureModel } from '../js/model/featureModel.js';
import { childPath, ROOT_PATH } from '../js/model/paths.js';

// The real Python, as the worker runs it (needs scripts/pyodide-assets.mjs, run by pretest)
async function python() {
  const pyodide = await loadPyodide({ packageBaseUrl: fileURLToPath(new URL('../public/pyodide/', import.meta.url)) });
  await pyodide.loadPackage('python-sat', { messageCallback: () => {} });
  pyodide.FS.writeFile('analysis.py', fs.readFileSync(new URL('../py/analysis.py', import.meta.url), 'utf8'));
  const module = pyodide.pyimport('analysis');
  const analyze = model => {
    const results = {};
    for (const step of module.analyze(JSON.stringify(model), JSON.stringify(Object.keys(PARTS.sat)))) Object.assign(results, JSON.parse(step));
    return results;
  };
  const counting = async model => {
    const input = JSON.parse(module.counting_input(JSON.stringify(model)));
    const results = {};
    for await (const step of countingSteps(input, spur, { parts: Object.keys(PARTS.counting) })) Object.assign(results, step);
    return results;
  };
  return { analyze, counting };
}

let loaded;
const pythonOnce = () => (loaded ??= python());

// The valid configurations, by trying every selection of features
function configurationsOf({ features, constraints }) {
  const nodes = [];
  (function walk(node, parent) {
    const at = nodes.push({ node, parent }) - 1;
    node.children?.forEach(child => walk(child, at));
  })(features, null);
  const at = new Map(nodes.map(({ node }, i) => [node.name, i]));
  const holds = constraints.map(constraint => {
    const code = constraint.replace(/'([^']+)'/g, (_, name) => `s[${at.get(name)}]`)
      .replace(/<=>/g, '===').replace(/=>/g, '<=').replace(/&/g, '&&').replace(/\|/g, '||');
    return new Function('s', `return !!(${code})`); // enough for the flat constraints used here
  });
  const valid = s => s[0] && holds.every(check => check(s)) && nodes.every(({ node, parent }, i) => {
    if (parent !== null && s[i] && !s[parent]) return false;
    if (parent !== null && node.type === 'mandatory' && s[parent] && !s[i]) return false;
    const selected = type => nodes.filter((n, j) => n.parent === i && n.node.type === type).map(n => s[at.get(n.node.name)]);
    return !s[i] || ['or', 'xor'].every(type => {
      const group = selected(type);
      const count = group.filter(Boolean).length;
      return !group.length || (type === 'or' ? count > 0 : count === 1);
    });
  });

  const configurations = [];
  for (let bits = 0; bits < 2 ** nodes.length; bits++) {
    const s = nodes.map((_, i) => !!(bits >> i & 1));
    if (valid(s)) configurations.push(s);
  }
  return { nodes, configurations };
}

// The counts, from the configurations
function bruteCounts(model) {
  const { nodes, configurations } = configurationsOf(model);
  const results = { configurations: String(configurations.length) };
  if (configurations.length) results.commonality = nodes.map((_, i) => String(configurations.filter(s => s[i]).length));
  return results;
}

// The same results as the SAT-based analyses
function bruteForce(model) {
  const { nodes, configurations } = configurationsOf(model);
  if (!configurations.length) return { void: true, skipped: 0 };
  const all = nodes.map((_, i) => i);
  const core = all.filter(i => configurations.every(s => s[i]));
  const dead = all.filter(i => configurations.every(s => !s[i]));
  const falseOptional = all.filter(i => nodes[i].node.type === 'optional' && !dead.includes(i)
    && configurations.every(s => !s[nodes[i].parent] || s[i]));
  const classes = new Map();
  for (const i of all) {
    const key = configurations.map(s => +s[i]).join('');
    classes.set(key, [...(classes.get(key) ?? []), i]);
  }
  const atomicSets = [...classes.values()].filter(set => set.length > 1).sort();
  return { void: false, skipped: 0, core, dead, falseOptional, atomicSets };
}

// A pseudo-random model, the same for the same seed
function randomModel(seed) {
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = list => list[Math.floor(random() * list.length)];
  const root = { name: 'F0', type: 'mandatory' };
  const nodes = [root];
  while (nodes.length < 9) {
    const parent = pick(nodes.filter(node => !node.children));
    const group = random() < 0.4 ? pick(['or', 'xor']) : null;
    parent.children = Array.from({ length: 2 + Math.floor(random() * 2) }, () => {
      const child = { name: `F${nodes.length}`, type: group ?? pick(['mandatory', 'optional']) };
      nodes.push(child);
      return child;
    });
  }
  const literal = () => `${random() < 0.3 ? '!' : ''}'${pick(nodes).name}'`;
  const constraints = Array.from({ length: Math.floor(random() * 4) },
    () => `${literal()} ${pick(['=>', '|', '&', '<=>'])} ${literal()}`);
  return { features: root, constraints };
}

test('counting with SPUR agrees with trying every configuration', async () => {
  const { counting } = await pythonOnce();
  for (let seed = 1; seed <= 150; seed++) {
    const model = randomModel(seed);
    assert.deepEqual(await counting(model), bruteCounts(model), JSON.stringify(model));
  }
  // A large alternative group, whose encoding must not add models of its own
  const many = type => Array.from({ length: 9 }, (_, i) => ({ name: `${type}${i}`, type }));
  const large = { features: { name: 'R', children: many('xor') }, constraints: ["'xor1' | 'xor2'"] };
  assert.deepEqual(await counting(large), bruteCounts(large));
});

test('the Python analyses agree with trying every configuration', async () => {
  const { analyze } = await pythonOnce();
  for (let seed = 1; seed <= 150; seed++) {
    const model = randomModel(seed);
    const found = analyze(model);
    assert.deepEqual(found, bruteForce(model), JSON.stringify(model));
  }
  const unreadable = analyze({ features: { name: 'R' }, constraints: ['(imp R R)', "'R' => 'Gone'"] });
  assert.equal(unreadable.skipped, 2);
  const nested = analyze({ features: { name: 'R', children: [{ name: 'A', type: 'optional' }] }, constraints: ["!(!'A' => ('R' <=> !'R'))"] });
  assert.equal(nested.void, false);
  assert.deepEqual(nested.dead, [1]);
});

// A solver that notes what it is asked for
function fakeSolver() {
  const runs = [];
  return { runs, run: (model, request, handlers) => runs.push({ ...request, ...handlers }), cancel: () => {} };
}

const abc = () => new FeatureModel({ features: { name: 'R', type: 'mandatory', children: [
  { name: 'A', type: 'optional' }, { name: 'B', type: 'optional' }
] } });

test('analyses run by themselves only for small models and follow changes', () => {
  const solver = fakeSolver(), { runs } = solver;
  const model = abc();
  let ready = 0;
  const analysis = new ModelAnalysis(model, solver, { onReady: () => ready++ });
  analysis.resume({ announce: true });
  assert.deepEqual(runs[0].parts, ['core', 'falseOptional', 'atomicSets']);
  runs[0].onPart({ void: false, skipped: 0 });
  runs[0].onPart({ core: [0], dead: [1] });
  runs[0].onPart({ falseOptional: [] });
  runs[0].onPart({ atomicSets: [[0, 2]] });
  runs[0].onDone();
  assert.equal(ready, 1);
  assert.equal(analysis.snapshot.state, 'done');
  analysis.run();
  assert.equal(runs.length, 1, 'nothing is missing');
  assert.deepEqual(analysisData(analysis.snapshot), {
    valid: true,
    skippedConstraints: 0,
    core: { count: 1, features: ['R'] },
    dead: { count: 1, features: ['A'] },
    falseOptional: { count: 0, features: [] },
    atomicSets: { count: 1, sets: [['R', 'B']] }
  });

  model.rename(childPath(ROOT_PATH, 'A'), 'A2');
  assert.equal(runs.length, 1, 'a rename needs no run');
  const namesOf = id => analysisResults(analysis.snapshot).find(result => result.id === id).features.map(f => f.name);
  assert.deepEqual(namesOf('dead'), ['A2']);
  assert.deepEqual(namesOf('variant'), ['B']);

  model.setType(childPath(ROOT_PATH, 'B'), 'mandatory');
  assert.equal(runs.length, 2);
  assert.equal(analysis.snapshot.state, 'running');

  const children = Array.from({ length: AUTO_LIMIT }, (_, i) => ({ name: `F${i}`, type: 'optional' }));
  const large = new ModelAnalysis(new FeatureModel({ features: { name: 'R', children } }), solver, {});
  large.resume();
  assert.equal(large.snapshot.state, 'idle');
  assert.equal(runs.length, 2);
});

test('what is finished is stored and not computed again', () => {
  const solver = fakeSolver(), { runs } = solver;
  const stored = [];
  const analysis = new ModelAnalysis(abc(), solver, { onStore: () => stored.push(analysisData(analysis.snapshot)) });
  analysis.resume();
  runs[0].onPart({ void: false, skipped: 0 });
  runs[0].onPart({ core: [0], dead: [] });
  assert.deepEqual(stored.at(-1), {
    valid: true, skippedConstraints: 0, core: { count: 1, features: ['R'] }, dead: { count: 0, features: [] }
  });

  // as after a reload in the middle of the run
  const reopened = new ModelAnalysis(abc(), solver, {});
  assert.equal(reopened.restore(JSON.stringify(stored.at(-1))), true);
  reopened.resume();
  assert.deepEqual(runs[1].known, { void: false, skipped: 0, core: [0], dead: [] });
  runs[1].onPart({ falseOptional: [] });
  runs[1].onPart({ atomicSets: [] });
  runs[1].onDone();
  assert.equal(reopened.snapshot.state, 'done');

  reopened.recompute(['atomicSets']);
  assert.deepEqual(runs[2].parts, ['atomicSets']);
  assert.ok(!('atomicSets' in runs[2].known) && 'falseOptional' in runs[2].known);
  assert.equal(reopened.restore('{"valid":true}'), false, 'something has run meanwhile');
  assert.equal(new ModelAnalysis(abc(), solver, {}).restore('{"valid":true,"core":{"features":["Gone"]}}'), false);
  assert.deepEqual(analysisData({ results: { void: true, skipped: 1 }, names: ['R'] }),
    { valid: false, skippedConstraints: 1 });
});

test('counting keeps what it found when it times out, and both survive being stored', () => {
  const solver = fakeSolver(), { runs } = solver;
  const create = () => new ModelAnalysis(abc(), solver, { kind: 'counting', read: readCounting });

  const analysis = create();
  analysis.run();
  runs[0].onPart({ configurations: '4' });
  runs[0].onPart({ commonality: ['4', '2', '2'] });
  runs[0].onDone();
  const data = countingData(analysis.snapshot);
  assert.deepEqual(data.commonality[1], { feature: 'A', configurations: '2', commonality: 0.5 });
  const reopened = create();
  assert.equal(reopened.restore(JSON.stringify(data)), true);
  assert.deepEqual(countingData(reopened.snapshot), data);

  const slow = create();
  slow.run();
  runs[1].onPart({ configurations: '4' });
  runs[1].onTimeout();
  assert.equal(slow.snapshot.state, 'timeout');
  const again = create();
  assert.equal(again.restore(JSON.stringify(countingData(slow.snapshot))), true);
  again.resume();
  assert.equal(again.snapshot.state, 'timeout');
  assert.equal(runs.length, 2, 'neither restoring nor opening runs what timed out');
  again.run();
  assert.equal(runs[2].known.configurations, '4', 'a retry keeps the total');
});
