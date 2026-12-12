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
