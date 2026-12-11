import test from 'node:test';
import assert from 'node:assert/strict';
import { FeatureModel } from '../js/model/featureModel.js';
import { normalizeGroups } from '../js/model/normalize.js';
import { ViewState } from '../js/state/viewState.js';
import { buildViewTree } from '../js/render/viewTree.js';
import { formatConstraint } from '../js/model/constraintFormat.js';
import { PATH_SEP } from '../js/model/paths.js';

const path = (...names) => ['root', ...names].join(PATH_SEP);

function sample() {
  return new FeatureModel({
    features: {
      name: 'Root', type: 'mandatory',
      children: [
        { name: 'A', type: 'mandatory' },
        { name: 'B', type: 'optional', children: [{ name: 'B1', type: 'or' }, { name: 'B2', type: 'or' }, { name: 'B3', type: 'or' }] },
        { name: 'C', type: 'optional' }
      ]
    },
    constraints: ["'A' & 'B1' => !'C'"]
  });
}

test('rename updates constraints, emits events and rejects illegal names', () => {
  const model = sample();
  const events = [];
  model.on('rename', e => events.push(e));
  model.rename(path('A'), ' Alpha ');
  assert.equal(model.get(path('Alpha')).name, 'Alpha');
  assert.deepEqual(model.constraints, ["'Alpha' & 'B1' => !'C'"]);
  assert.equal(events[0].newPath, path('Alpha'));
  assert.match(model.validateName(path('Alpha'), ''), /empty/);
  assert.match(model.validateName(path('Alpha'), "it's"), /quotes/);
  assert.match(model.validateName(path('Alpha'), 'B2'), /already exists/);
  assert.throws(() => model.rename(path('Alpha'), 'C'));
  assert.equal(model.validateName(path('Alpha'), 'Alpha'), null);
});

test('setType: groups apply to all siblings, features dissolve groups', () => {
  const model = sample();
  model.setType(path('B', 'B2'), 'xor');
  assert.deepEqual(model.get(path('B')).children.map(c => c.type), ['xor', 'xor', 'xor']);
  model.setType(path('B', 'B2'), 'mandatory');
  assert.deepEqual(model.get(path('B')).children.map(c => c.type), ['optional', 'mandatory', 'optional']);
  assert.equal(model.canChangeType(path('B', 'B1'), 'or'), true);
  assert.equal(model.canChangeType('root', 'optional'), false);
});

test('normalizeGroups turns single-member groups into mandatory features', () => {
  const tree = { name: 'R', children: [{ name: 'X', type: 'xor', children: [{ name: 'Y', type: 'or' }] }] };
  normalizeGroups(tree);
  assert.equal(tree.children[0].type, 'mandatory');
  assert.equal(tree.children[0].children[0].type, 'mandatory');
});

test('ViewState merges adjacent hidden runs and follows renames', () => {
  const view = new ViewState();
  view.hideSiblings('p', [0, 1]);
  view.hideSiblings('p', [4]);
  view.hideSiblings('p', [2]);
  assert.deepEqual(view.hiddenGroups('p'), [[0, 1, 2], [4]]);
  view.toggleCollapsed(path('B'));
  view.hideSiblings(path('B'), [1]);
  view.rekey(path('B'), path('Bee'));
  assert.ok(view.isCollapsed(path('Bee')));
  assert.deepEqual(view.hiddenGroups(path('Bee')), [[1]]);
});

test('buildViewTree folds collapsed subtrees and replaces hidden runs by indicators', () => {
  const model = sample();
  const view = new ViewState();
  view.toggleCollapsed(path('B'));
  let tree = buildViewTree(model.root, view);
  assert.equal(tree.children[1].collapsed, true);
  assert.equal(tree.children[1].children.length, 0);

  view.toggleCollapsed(path('B'));
  view.hideSiblings(path('B'), [0, 1]);
  tree = buildViewTree(model.root, view);
  const kids = tree.children[1].children;
  assert.deepEqual(kids.map(k => k.indicator?.type ?? k.model.name), ['left', 'B3']);
  assert.equal(kids[0].indicator.count, 2);
});

test('formatConstraint breaks at the outermost operators', () => {
  const lines = c => formatConstraint(c, 30).map(l => ' '.repeat(l.indent) + l.text);
  assert.deepEqual(lines("('Feature A' & 'Feature B1') | 'Feature C' => !'Feature B2'"), [
    '(Feature A & Feature B1)', '| Feature C', '=> !Feature B2'
  ]);
  assert.deepEqual(formatConstraint("'A' => 'B'", 80), [{ indent: 0, text: 'A => B' }]);
  assert.ok(formatConstraint('free text that is not a constraint at all', 20).length > 1);
});

test('constraintMetrics and the depth limit', async () => {
  const { constraintMetrics } = await import('../js/model/constraintFormat.js');
  assert.deepEqual(constraintMetrics("('A' & 'B') | 'C' => !'D'"), { size: 8, features: 4, depth: 3 });
  assert.deepEqual(constraintMetrics("'A'"), { size: 1, features: 1, depth: 0 });
  const nested = "'A' => ('B' & ('C' | ('D' & 'E')))";
  assert.equal(formatConstraint(nested, 200).length, 2);
  assert.equal(formatConstraint(nested, 200, { depthLimit: 10 }).length, 1);
});

test('revealMinimal expands ancestors and unhides the feature', () => {
  const model = sample();
  const view = new ViewState();
  view.toggleCollapsed(path('B'));
  view.hideSiblings(path('B'), [0, 1]);
  const paths = model.pathsOf(['B2', 'Nope']);
  assert.equal(paths.size, 1);
  view.revealMinimal(model.root, [paths.get('B2')]);
  assert.equal(view.isCollapsed(path('B')), false);
  assert.deepEqual(view.hiddenGroups(path('B')), []);
  const tree = buildViewTree(model.root, view);
  assert.equal(tree.children[1].children.length, 3);
});

function deep() {
  const f = (name, children) => ({ name, type: 'optional', ...(children && { children }) });
  return new FeatureModel({
    features: { name: 'Root', type: 'mandatory', children: [
      f('X', [f('Y', [f('Z', [f('T1'), f('T2'), f('T3')]), f('Z2')]), f('Y2')]),
      f('W')
    ] },
    constraints: []
  });
}

test('revealMinimal elides levels that only lead to the target and keeps the rest', () => {
  const model = deep();
  const view = new ViewState();
  view.collapseDeeperThan(model.root, 0); // X and W collapsed, X is visible
  view.revealMinimal(model.root, [path('X', 'Y', 'Z', 'T2')]);
  assert.ok(!view.isElided(path('X')), 'X was already visible');
  assert.ok(view.isElided(path('X', 'Y')));
  assert.ok(!view.isElided(path('X', 'Y', 'Z')), 'the parent of the target stays');
  const tree = buildViewTree(model.root, view);
  const x = tree.children[0];
  assert.deepEqual(x.children.map(c => c.model?.name ?? c.indicator.type), ['gap', 'Y2']);
  const gap = x.children[0];
  assert.deepEqual(gap.indicator.names, ['Y']);
  const z = gap.children[0];
  assert.equal(z.model.name, 'Z');
  assert.deepEqual(z.children.map(c => c.model.name), ['T1', 'T2', 'T3']);
  assert.equal(tree.children[1].model.name, 'W');
});

test('focusOn keeps only targets, their parents and branch points', () => {
  const model = deep();
  const view = new ViewState();
  view.focusOn(model.root, [path('X', 'Y', 'Z', 'T1'), path('X', 'Y2')]);
  const names = [];
  const walk = n => { names.push(n.model?.name ?? n.indicator.type); n.children.forEach(walk); };
  walk(buildViewTree(model.root, view));
  for (const keep of ['Root', 'X', 'Z', 'T1', 'Y2', 'gap']) assert.ok(names.includes(keep), keep);
  for (const drop of ['Y', 'T2', 'T3', 'Z2', 'W']) assert.ok(!names.includes(drop), drop);
  const copy = view.clone();
  copy.rekey(path('X'), path('XX'));
  assert.ok(copy.isElided(path('XX', 'Y')) && view.isElided(path('X', 'Y')));
});
