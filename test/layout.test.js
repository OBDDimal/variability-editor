import test from 'node:test';
import assert from 'node:assert/strict';
import * as d3 from 'd3';
import { computeLayout, RECT_HEIGHT } from '../js/render/layout.js';

const leaf = name => ({ model: { name }, indicator: null, children: [] });
const node = (name, children) => ({ model: { name }, indicator: null, children });
const measureText = label => label.length * 8;
const options = { levelDistance: 100, siblingDistance: 25, measureText };

function layout(tree, extra = {}) {
  const root = d3.hierarchy(tree);
  computeLayout(root, { ...options, ...extra });
  return root;
}

function assertNoOverlap(root, minGap) {
  const levels = new Map();
  root.each(d => (levels.get(d.depth) ?? levels.set(d.depth, []).get(d.depth)).push(d));
  levels.forEach(nodes => {
    nodes.sort((a, b) => a.x - b.x);
    for (let i = 1; i < nodes.length; i++) {
      const gap = (nodes[i].x - nodes[i].width / 2) - (nodes[i - 1].x + nodes[i - 1].width / 2);
      assert.ok(gap >= minGap - 1e-9, `gap ${gap} between ${nodes[i - 1].label} and ${nodes[i].label}`);
    }
  });
}

test('layout centres parents over children and keeps the root at the origin', () => {
  const root = layout(node('Root', [leaf('A'), leaf('B'), leaf('C')]));
  assert.equal(root.x, 0);
  assert.equal(root.y, 0);
  const [a, b, c] = root.children;
  assert.equal(b.x, 0);
  assert.equal(a.x, -c.x);
  assert.equal(a.y, RECT_HEIGHT + 100);
});

test('wide cousins never overlap and siblings keep the sibling distance', () => {
  const kids = i => [leaf(`leaf-${i}-with-a-very-long-name-1`), leaf(`leaf-${i}-with-a-very-long-name-2`)];
  const root = layout(node('R', [node('X', kids(1)), node('Y', [leaf('y')]), node('Z', kids(3))]));
  assertNoOverlap(root, 25);
  root.each(d => {
    if (d.children) {
      for (let i = 1; i < d.children.length; i++) {
        const [l, r] = [d.children[i - 1], d.children[i]];
        assert.ok(r.x - r.width / 2 - (l.x + l.width / 2) >= 25 - 1e-9);
      }
    }
  });
});

test('narrow subtrees tuck under wide neighbours (contour-based placement)', () => {
  const deep = node('D', [leaf('d1'), leaf('d2')]);
  const root = layout(node('R', [leaf('single'), deep]));
  const [single, d] = root.children;
  // A leaf next to a subtree does not need to clear the subtree's grandchildren
  assert.ok(d.x - single.x < d.children[1].x - single.x);
});

test('layout of a large tree is fast', () => {
  const build = depth => (depth === 0 ? leaf('n') : node('n', Array.from({ length: 8 }, () => build(depth - 1))));
  const tree = build(4); // 4681 nodes
  const start = performance.now();
  layout(tree);
  assert.ok(performance.now() - start < 500);
});

test('scaled nodes get room: neighbours keep the sibling distance to the enlarged box', () => {
  const tree = node('Root', [leaf('A'), leaf('B'), leaf('C')]);
  const scaleOf = vn => (vn.model.name === 'B' ? 1.5 : 1);
  const root = layout(tree, { scaleOf });
  const [a, b, c] = root.children;
  assert.equal(b.scale, 1.5);
  const gapAB = (b.x - b.width * 1.5 / 2) - (a.x + a.width / 2);
  const gapBC = (c.x - c.width / 2) - (b.x + b.width * 1.5 / 2);
  assert.ok(Math.abs(gapAB - 25) < 1e-9 && Math.abs(gapBC - 25) < 1e-9);
});

test('an indicator keeps the full sibling distance to an enlarged neighbour', () => {
  const indicator = { model: null, indicator: { type: 'right' }, children: [] };
  const tree = node('Root', [leaf('A'), indicator]);
  const gapTo = scaleOf => {
    const [a, ind] = layout(tree, { scaleOf: d => (d.model?.name === scaleOf ? 1.5 : 1) }).children;
    return (ind.x - ind.extent / 2) - (a.x + a.extent / 2);
  };
  assert.equal(gapTo('none'), 25 * 0.25);
  assert.equal(gapTo('A'), 25);
});

test('edgesAt: borders the pointer is close to, the bottom being the panel separator', async () => {
  const { edgesAt } = await import('../js/render/legendSnap.js');
  assert.deepEqual(edgesAt(500, 300, 1000, 600), []);
  assert.deepEqual(edgesAt(500, 10, 1000, 600), ['top']);
  assert.deepEqual(edgesAt(10, 300, 1000, 600), ['left']);
  assert.deepEqual(edgesAt(990, 300, 1000, 600), ['right']);
  assert.deepEqual(edgesAt(990, 590, 1000, 600), ['bottom', 'right']);
  assert.deepEqual(edgesAt(10, 10, 1000, 600), ['top', 'left']);
});
