export const RECT_WIDTH = 100;
export const RECT_HEIGHT = 30;
const TEXT_PADDING = 24;
// Size factor of pinned-highlighted features. Must match `.fme-pinned > .fme-node-body`
// in fm.css, which draws the node at that scale.
export const HIGHLIGHT_SCALE = 1.5;

export const isIndicator = d => !!d.data.indicator;

// Shortens names that are mostly digits/symbols (ids, hashes)
export function displayText(name) {
  const first6 = name.slice(0, 6);
  const letterCount = (first6.match(/[a-zA-Z]/g) || []).length;
  return name.length > 6 && letterCount <= 3 ? first6 : name;
}

// Positions the nodes of a d3 hierarchy of view nodes (see viewTree.js).
// Sets on every node: x, y (centre), width (box width), scale (drawing size
// factor, from `scaleOf(viewNode)`), extent (size along the sibling axis, scaled)
// and label (text shown).
//
// Tidy-tree layout with variable node sizes, in linear time per subtree merge:
// every subtree is summarized by its contour (leftmost and rightmost edge per
// level). Subtrees are placed left to right as close as the contours allow,
// and a parent is centred over its children. Layout runs vertically;
// horizontal swaps the axes at the end.
export function computeLayout(root, { direction, levelDistance, siblingDistance, measureText, scaleOf = () => 1 }) {
  root.each(d => {
    if (isIndicator(d)) {
      d.width = RECT_HEIGHT;
      d.label = '';
    } else {
      d.label = displayText(d.data.model.name);
      d.width = Math.max(RECT_WIDTH, measureText(d.label) + TEXT_PADDING);
    }
    d.scale = scaleOf(d.data);
    d.extent = (direction === 'v' ? d.width : RECT_HEIGHT) * d.scale;
  });

  // Minimum space between two neighbouring nodes of one level. `depth` is
  // relative to the merged siblings: 0 means the siblings themselves.
  const gap = (leftIsIndicator, rightIsIndicator, depth) => {
    if (depth > 0) return 1.5 * siblingDistance;
    return leftIsIndicator || rightIsIndicator ? 0.25 * siblingDistance : siblingDistance;
  };

  // Sets `rel` (offset of a node from its parent's centre) for all descendants
  // and returns the contour of the subtree, relative to its own centre.
  function place(node) {
    const half = node.extent / 2;
    const indicator = isIndicator(node);
    if (!node.children) return { left: [-half], right: [half], leftInd: [indicator], rightInd: [indicator] };

    const kids = node.children;
    const offsets = [0];
    const acc = place(kids[0]);
    for (let i = 1; i < kids.length; i++) {
      const c = place(kids[i]);
      const shared = Math.min(acc.right.length, c.left.length);
      let shift = -Infinity;
      for (let depth = 0; depth < shared; depth++) {
        shift = Math.max(shift, acc.right[depth] - c.left[depth] + gap(acc.rightInd[depth], c.leftInd[depth], depth));
      }
      offsets.push(shift);
      for (let depth = 0; depth < c.left.length; depth++) {
        if (depth < acc.right.length) {
          acc.right[depth] = c.right[depth] + shift;
          acc.rightInd[depth] = c.rightInd[depth];
        } else {
          acc.left.push(c.left[depth] + shift);
          acc.leftInd.push(c.leftInd[depth]);
          acc.right.push(c.right[depth] + shift);
          acc.rightInd.push(c.rightInd[depth]);
        }
      }
    }
    const center = (acc.left[0] + acc.right[0]) / 2;
    kids.forEach((kid, i) => { kid.rel = offsets[i] - center; });
    return {
      left: [-half, ...acc.left.map(x => x - center)],
      right: [half, ...acc.right.map(x => x - center)],
      leftInd: [indicator, ...acc.leftInd],
      rightInd: [indicator, ...acc.rightInd]
    };
  }
  place(root);

  const levelY = direction === 'h' ? levelPositionsByWidth(root, levelDistance) : null;
  root.x = 0;
  root.each(d => {
    if (d.parent) d.x = d.parent.x + d.rel;
    d.y = levelY ? levelY[d.depth] : d.depth * (RECT_HEIGHT + levelDistance);
  });
  if (direction === 'h') root.each(d => { [d.x, d.y] = [d.y, d.x]; });
}

// Horizontal: a level is as wide as its widest node. Root centre at 0.
function levelPositionsByWidth(root, levelDistance) {
  const widest = [];
  root.each(d => { widest[d.depth] = Math.max(widest[d.depth] ?? 0, d.width * d.scale); });
  const centers = [];
  let offset = 0;
  widest.forEach((w, depth) => {
    centers[depth] = offset + w / 2;
    offset += w + levelDistance;
  });
  return centers.map(c => c - centers[0]);
}

