import test from 'node:test';
import assert from 'node:assert';
import { ViewState } from '../js/state/viewState.js';
import { FeatureModel } from '../js/model/featureModel.js';
import { childPath, ROOT_PATH } from '../js/model/paths.js';
test('unfoldTo', () => {
  const m = new FeatureModel({ features: { name: 'R', children: [{ name: 'A', children: [{ name: 'B', children: [{ name: 'C' }] }, { name: 'B2' }] }] } });
  const v = new ViewState(); v.collapseDeeperThan(m.root, 0); v.hideSiblings(childPath(ROOT_PATH,'A'), [0]);
  const p = childPath(childPath(childPath(ROOT_PATH,'A'),'B'),'C');
  assert(!v.isShown(m.root, p)); v.unfoldTo(m.root, p); assert(v.isShown(m.root, p));
});

test('unfoldAround', () => {
  const leaf = name => ({ name });
  const m = new FeatureModel({ features: { name: 'R', children: [
    { name: 'A', children: [{ name: 'B', children: [{ name: 'C', children: [leaf('D'), leaf('E')] }, leaf('B2')] }, leaf('A2')] },
    leaf('Z')] } });
  const v = new ViewState();
  v.collapseDeeperThan(m.root, 0);
  const A = childPath(ROOT_PATH, 'A'), B = childPath(A, 'B'), C = childPath(B, 'C');
  v.hideSiblings(C, [0]);
  v.unfoldTo(m.root, C);
  v.unfoldAround(m.root, C);
  assert(v.isShown(m.root, childPath(C, 'D')) && v.isShown(m.root, childPath(C, 'E')));
});

test('restoreAround undoes unfoldAround', () => {
  const m = new FeatureModel({ features: { name: 'R', children: [{ name: 'A', children: [{ name: 'B' }, { name: 'C' }] }] } });
  const v = new ViewState();
  const A = childPath(ROOT_PATH, 'A');
  v.collapsed.add(A);
  v.hideSiblings(A, [1]);
  const snapshot = v.snapshotAround(m.root, A);
  v.unfoldAround(m.root, A);
  assert(v.isShown(m.root, childPath(A, 'C')));
  v.restoreAround(A, snapshot);
  assert(v.isCollapsed(A) && v.hiddenGroups(A).flat().join() === '1');
});

test('keepChildVisible keeps one child through a restore', () => {
  const m = new FeatureModel({ features: { name: 'R', children: [{ name: 'A', children: [{ name: 'B' }, { name: 'C' }, { name: 'D' }] }] } });
  const v = new ViewState();
  const A = childPath(ROOT_PATH, 'A');
  v.collapsed.add(A);
  v.hideSiblings(A, [0, 1, 2]); // all three children hidden
  const snapshot = v.snapshotAround(m.root, A);
  v.unfoldAround(m.root, A);
  v.keepChildVisible(m.root, A, snapshot, 'C');
  v.restoreAround(A, snapshot);
  assert(!v.isCollapsed(A));
  assert(v.isShown(m.root, childPath(A, 'C')));
  assert(!v.isShown(m.root, childPath(A, 'B')) && !v.isShown(m.root, childPath(A, 'D')));
});

test('hiding every child collapses the parent instead', () => {
  const v = new ViewState();
  const A = childPath(ROOT_PATH, 'A');
  v.hideSiblings(A, [0], 3);
  v.hideSiblings(A, [1, 2], 3);
  assert(v.isCollapsed(A));
  assert.deepEqual(v.hiddenGroups(A), []);
});

test('collapseAbove elides what is between the root and the feature', () => {
  const m = new FeatureModel({ features: { name: 'R', children: [
    { name: 'A', children: [{ name: 'B', children: [{ name: 'C' }, { name: 'C2' }] }, { name: 'B2' }] },
    { name: 'Z' }] } });
  const v = new ViewState();
  const A = childPath(ROOT_PATH, 'A'), B = childPath(A, 'B'), C = childPath(B, 'C');
  v.collapseAbove(m.root, C);
  assert(v.isElided(A) && v.isElided(B) && v.isShown(m.root, C));
  assert(v.isShown(m.root, childPath(ROOT_PATH, 'Z')));
  assert(!v.isShown(m.root, childPath(A, 'B2')) && !v.isShown(m.root, childPath(B, 'C2')));
});

test('a hidden feature comes back folded', () => {
  const m = new FeatureModel({ features: { name: 'R', children: [
    { name: 'A', children: [{ name: 'B', children: [{ name: 'C' }] }] }, { name: 'Z' }] } });
  const v = new ViewState();
  const A = childPath(ROOT_PATH, 'A'), B = childPath(A, 'B');
  v.foldChildren(m.root, ROOT_PATH, [0]);
  v.hideSiblings(ROOT_PATH, [0], 2);
  v.unfoldAround(m.root, ROOT_PATH);
  assert(v.isShown(m.root, A) && v.isCollapsed(A) && v.isCollapsed(B));
});
