import test from 'node:test';
import assert from 'node:assert';
import { modelMetrics, constraintKind, MetricsCache } from '../js/model/metrics.js';
import { FeatureModel } from '../js/model/featureModel.js';
import { childPath, ROOT_PATH } from '../js/model/paths.js';

test('constraints are classed by what they say, not how they are written', () => {
  const kinds = {
    "'A' => 'B'": 'requires', "!'A' | 'B'": 'requires', "!'B' => !'A'": 'requires',
    "'A' => !'B'": 'excludes', "!('A' & 'B')": 'excludes',
    "'A' => 'B' & 'C'": 'pseudo', "'A' | 'B' => 'C'": 'pseudo', "'A' <=> 'B'": 'pseudo', "'A' => 'B' => !'C'": 'strict',
    "'A' | 'B'": 'strict', "'A' => 'B' | 'C'": 'strict', "!'A'": 'strict',
    '(imp A B)': 'unreadable'
  };
  for (const [constraint, kind] of Object.entries(kinds)) assert.equal(constraintKind(constraint), kind, constraint);
});

test('metrics of a small model', () => {
  const metrics = modelMetrics({
    features: { name: 'R', type: 'mandatory', children: [
      { name: 'A', type: 'mandatory', abstract: true, children: [{ name: 'B', type: 'xor' }, { name: 'C', type: 'xor' }] },
      { name: 'D', type: 'optional' }
    ] },
    constraints: ["'B' => 'D'", "!('C' & 'D')"]
  });
  const found = {};
  (function walk(list) {
    for (const { id, value, ratio, children } of list) {
      found[id] = ratio === undefined ? value : [value, Math.round(ratio * 100)];
      if (children) walk(children);
    }
  })(metrics);
  assert.deepEqual(
    [found.features, found.abstract, found.leaf, found.top, found.solitary, found.grouped],
    [5, [1, 20], [3, 60], [2, 40], [2, 40], [2, 40]]);
  assert.deepEqual([found.relationships, found.groups, found.xor], [3, [1, 33], [1, 100]]);
  assert.deepEqual([found.maxDepth, found.meanDepth, found.medianDepth, found.branching], [2, 1.67, 2, 2]);
  assert.deepEqual([found.constraints, found.requires, found.excludes, found.inConstraints], [2, [1, 50], [1, 50], [3, 60]]);
  assert.deepEqual([found.ecr, found.avgPerFeature, found.maxPerFeature], [0.6, 0.8, 2]);
  assert.equal(found.unreadable, undefined);
});

// The cache must always agree with computing from scratch, and reuse what it can
test('the metrics cache follows changes and only redoes what they touch', () => {
  const model = new FeatureModel({ features: { name: 'R', type: 'mandatory', children: [
    { name: 'A', type: 'optional', children: [{ name: 'B', type: 'optional' }, { name: 'C', type: 'optional' }] },
    { name: 'D', type: 'optional', abstract: true, children: [{ name: 'E', type: 'mandatory' }] }
  ] }, constraints: ["'B' => 'E'"] });
  const cache = new MetricsCache(model);
  const agrees = () => assert.deepEqual(cache.get(), modelMetrics(model.toJSON()));
  const A = childPath(ROOT_PATH, 'A');
  agrees();

  const before = cache.get();
  model.rename(A, 'A2');
  model.setMeta({ author: 'x' });
  assert.equal(cache.get(), before, 'nothing to compute');

  model.setType(childPath(childPath(ROOT_PATH, 'A2'), 'B'), 'xor');
  assert.equal(cache.get().at(-1), before.at(-1), 'the constraints are not looked at again');
  agrees();
});

test('the metrics cache takes added, moved and removed features', () => {
  // The model has no such mutations yet: change the tree and tell the cache as they would
  const listeners = [];
  const leaf = name => ({ name, type: 'optional' });
  const model = {
    root: { name: 'R', children: [{ ...leaf('A'), children: [leaf('B')] }, { ...leaf('C'), children: [leaf('D')] }] },
    constraints: ["'B' => 'D'"],
    on: (type, listener) => listeners.push(listener)
  };
  const cache = new MetricsCache(model);
  const change = detail => listeners.forEach(listener => listener(detail));
  const agrees = () => assert.deepEqual(cache.get(), modelMetrics({ features: model.root, constraints: model.constraints }));
  const [A, C] = model.root.children;
  agrees();

  C.children.push({ ...leaf('F'), children: [leaf('G')] });
  change({ kind: 'add', paths: [childPath(ROOT_PATH, 'C')] });
  agrees();
  A.children.push(C.children.pop());
  change({ kind: 'move', paths: [childPath(ROOT_PATH, 'C'), childPath(ROOT_PATH, 'A')] });
  agrees();
  A.children = [];
  change({ kind: 'remove', paths: [childPath(ROOT_PATH, 'A')] });
  agrees();
  model.root.children = [];
  change({ kind: 'remove', paths: [ROOT_PATH] });
  agrees();
});
