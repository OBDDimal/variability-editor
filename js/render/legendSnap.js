// DOM-free part of the legend's border snapping. The legend snaps to the top, left
// and right border and to the separator above the constraints panel (the bottom of
// the diagram area), two of them in a corner. Only the snapped axis is fixed; along
// the border it stays where it was dropped.
export const EDGES = ['top', 'bottom', 'left', 'right'];
const SNAP_DISTANCE = 60; // pointer distance from a border that counts as "at the border"

// The borders of the area (width x height) the pointer is close to
export function edgesAt(x, y, width, height) {
  const edges = [];
  if (y < SNAP_DISTANCE) edges.push('top');
  else if (y > height - SNAP_DISTANCE) edges.push('bottom');
  if (x < SNAP_DISTANCE) edges.push('left');
  else if (x > width - SNAP_DISTANCE) edges.push('right');
  return edges;
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(value, max));
}
