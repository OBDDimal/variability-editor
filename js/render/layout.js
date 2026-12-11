const RECT_WIDTH = 100;
export const RECT_HEIGHT = 30;
const TEXT_PADDING = 24;
// Size factor of pinned-highlighted features. Must match `.fme-pinned > .fme-node-body`
// in fm.css, which draws the node at that scale.
export const HIGHLIGHT_SCALE = 1.5;

export const isIndicator = d => !!d.data.indicator;

// Top and bottom edge of a laid-out node (the box grows about its centre when highlighted)
export const topOf = d => d.y - RECT_HEIGHT * d.scale / 2;
export const bottomOf = d => d.y + RECT_HEIGHT * d.scale / 2;

// Shortens names that are mostly digits/symbols (ids, hashes)
export function displayText(name) {
  const first6 = name.slice(0, 6);
  const letterCount = (first6.match(/[a-zA-Z]/g) || []).length;
  return name.length > 6 && letterCount <= 3 ? first6 : name;
}

// Positions the nodes of a d3 hierarchy of view nodes (see viewTree.js).
// Sets on every node: x, y (centre), width (box width), scale (drawing size
// factor, from `scaleOf(viewNode)`), extent (width along the level, scaled)
// and label (text shown).
//
// Tidy-tree layout with variable node sizes, in linear time per subtree merge:
// every subtree is summarized by its contour (leftmost and rightmost edge per
// level). Subtrees are placed left to right as close as the contours allow,
// and a parent is centred over its children.
export function computeLayout(root, { levelDistance, siblingDistance, measureText, scaleOf = () => 1 }) {
  root.each(d => {
    if (isIndicator(d)) {
      d.width = RECT_HEIGHT;
      d.label = '';
    } else {
      d.label = displayText(d.data.model.name);
      d.width = Math.max(RECT_WIDTH, measureText(d.label) + TEXT_PADDING);
    }
    d.scale = scaleOf(d.data);
    d.extent = d.width * d.scale;
  });

  // Minimum space between two neighbouring nodes of one level. `depth` is
  // relative to the merged siblings: 0 means the siblings themselves.
  // An indicator sits close to its neighbour, unless that one is drawn enlarged.
  const gap = (leftKind, rightKind, depth) => {
    if (depth > 0) return 1.5 * siblingDistance;
    const tight = (leftKind === 'indicator' && rightKind !== 'enlarged') || (rightKind === 'indicator' && leftKind !== 'enlarged');
    return tight ? 0.25 * siblingDistance : siblingDistance;
  };

  // Sets `rel` (offset of a node from its parent's centre) for all descendants
  // and returns the contour of the subtree, relative to its own centre.
  function place(node) {
    const half = node.extent / 2;
    const kind = isIndicator(node) ? 'indicator' : node.scale > 1 ? 'enlarged' : 'plain';
    if (!node.children) return { left: [-half], right: [half], leftKind: [kind], rightKind: [kind] };

    const kids = node.children;
    const offsets = [0];
    const acc = place(kids[0]);
    for (let i = 1; i < kids.length; i++) {
      const c = place(kids[i]);
      const shared = Math.min(acc.right.length, c.left.length);
      let shift = -Infinity;
      for (let depth = 0; depth < shared; depth++) {
        shift = Math.max(shift, acc.right[depth] - c.left[depth] + gap(acc.rightKind[depth], c.leftKind[depth], depth));
      }
      offsets.push(shift);
      for (let depth = 0; depth < c.left.length; depth++) {
        if (depth < acc.right.length) {
          acc.right[depth] = c.right[depth] + shift;
          acc.rightKind[depth] = c.rightKind[depth];
        } else {
          acc.left.push(c.left[depth] + shift);
          acc.leftKind.push(c.leftKind[depth]);
          acc.right.push(c.right[depth] + shift);
          acc.rightKind.push(c.rightKind[depth]);
        }
      }
    }
    const center = (acc.left[0] + acc.right[0]) / 2;
    kids.forEach((kid, i) => { kid.rel = offsets[i] - center; });
    return {
      left: [-half, ...acc.left.map(x => x - center)],
      right: [half, ...acc.right.map(x => x - center)],
      leftKind: [kind, ...acc.leftKind],
      rightKind: [kind, ...acc.rightKind]
    };
  }
  place(root);

  root.x = 0;
  root.each(d => {
    if (d.parent) d.x = d.parent.x + d.rel;
    d.y = d.depth * (RECT_HEIGHT + levelDistance);
  });
}
