import { topOf, bottomOf } from './layout.js';

// Or/alternative group marker: a pie slice at the parent, spanning the
// connection points of the outer children. Returns the SVG path data.
export function arcPath(parent, children, levelDistance) {
  const { cx, cy, r, startAngle, endAngle } = getArcAngles(parent, children, levelDistance);
  return describeFilledArc(cx, cy, r, startAngle, endAngle);
}

function describeFilledArc(cx, cy, r, startAngle, endAngle) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';
  return ['M', cx, cy, 'L', start.x, start.y, 'A', r, r, 0, largeArcFlag, 0, end.x, end.y, 'Z'].join(' ');
}

// Angle 0 points up, increasing clockwise
function polarToCartesian(cx, cy, r, angle) {
  const rad = (angle - 90) * Math.PI / 180.0;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function getArcAngles(parent, children, levelDistance) {
  const cx = parent.x;
  const cy = bottomOf(parent);
  const angleTo = child => {
    const dx = child.x - cx;
    const dy = topOf(child) - cy;
    return Math.atan2(dy, dx) * 180 / Math.PI + 90;
  };
  const angles = [angleTo(children[0]), angleTo(children[children.length - 1])].sort((a, b) => a - b);
  return { cx, cy, r: levelDistance / 3, startAngle: angles[0], endAngle: angles[1] };
}
