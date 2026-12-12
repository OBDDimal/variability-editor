import { formatConstraint } from '../model/constraintFormat.js';
import { t } from '../i18n/i18n.js';

// Builds a standalone SVG of the diagram as shown on screen: tree, constraints
// below it and optionally the legend. Styles are resolved and inlined, because
// the exported file can't see our stylesheets or theme variables.

const EXPORT_STYLE_PROPS = [
  'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray',
  'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'text-decoration'
];

// Copies the resolved style of `src` and its subtree onto `dst`, a deep clone of it, as
// presentation attributes: exported files can't see our stylesheets or theme variables.
function inlineStyles(src, dst) {
  const computed = getComputedStyle(src);
  EXPORT_STYLE_PROPS.forEach(prop => dst.setAttribute(prop, computed.getPropertyValue(prop)));
  Array.from(src.children).forEach((child, i) => inlineStyles(child, dst.children[i]));
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const EXPORT_PADDING = 20;

function svgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
  return el;
}

function svgText(content, x, y, { family, size, weight = 'normal', fill, anchor = 'start' }) {
  const text = svgElement('text', {
    x, y, 'text-anchor': anchor, 'dominant-baseline': 'central',
    'font-family': family, 'font-size': size, 'font-weight': weight, fill
  });
  text.textContent = content;
  return text;
}

function textStyle(el) {
  const style = getComputedStyle(el);
  return { family: style.fontFamily, size: style.fontSize, weight: style.fontWeight, fill: style.color };
}

// Rectangle with only the top corners rounded
function topRoundedRect(x, y, w, h, r, attrs) {
  return svgElement('path', {
    d: `M${x},${y + h} V${y + r} a${r},${r} 0 0 1 ${r},${-r} H${x + w - r} a${r},${r} 0 0 1 ${r},${r} V${y + h} Z`,
    ...attrs
  });
}

// The legend as it is laid out on screen: frame, title bar and the visible entries.
function buildLegendExport(legend) {
  const box = legend.getBoundingClientRect();
  const group = svgElement('g');
  const at = rect => ({ x: rect.left - box.left, y: rect.top - box.top });
  const frame = getComputedStyle(legend);
  const radius = parseFloat(frame.borderTopLeftRadius) || 0;
  const border = frame.borderTopColor;

  group.appendChild(svgElement('rect', {
    x: 0.75, y: 0.75, width: box.width - 1.5, height: box.height - 1.5, rx: radius,
    fill: frame.backgroundColor, stroke: border, 'stroke-width': 1.5
  }));

  const handle = legend.querySelector('.fme-legend-drag-handle');
  const handleBox = handle.getBoundingClientRect();
  const handleStyle = getComputedStyle(handle);
  group.appendChild(topRoundedRect(0.75, 0.75, box.width - 1.5, handleBox.height - 0.75, radius, {
    fill: handleStyle.backgroundColor, stroke: border, 'stroke-width': 1.5
  }));
  group.appendChild(svgText('Legend', parseFloat(handleStyle.paddingLeft), handleBox.height / 2, textStyle(handle)));

  legend.querySelectorAll('.fme-legend-sep:not(.fme-hidden)').forEach(sep => {
    const sepBox = sep.getBoundingClientRect();
    const pos = at(sepBox);
    group.appendChild(svgElement('line', {
      x1: pos.x, x2: pos.x + sepBox.width, y1: pos.y + sepBox.height / 2, y2: pos.y + sepBox.height / 2,
      stroke: border, 'stroke-opacity': 0.4, 'stroke-width': 1
    }));
  });
  legend.querySelectorAll('[data-legend-type]:not(.fme-hidden)').forEach(row => {
    const icon = row.querySelector('svg');
    const copy = icon.cloneNode(true);
    inlineStyles(icon, copy);
    const iconPos = at(icon.getBoundingClientRect());
    copy.setAttribute('x', iconPos.x);
    copy.setAttribute('y', iconPos.y);
    group.appendChild(copy);

    const label = row.querySelector('.fme-legend-col-label');
    if (label) {
      const labelBox = label.getBoundingClientRect();
      const pos = at(labelBox);
      group.appendChild(svgText(label.textContent, pos.x, pos.y + labelBox.height / 2, textStyle(label)));
    }
  });
  return { group, width: box.width, height: box.height };
}

function measureTextWidth(text, family, size) {
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = `${size} ${family}`;
  return ctx.measureText(text).width;
}

// Cross-tree constraints below the tree, broken at operators to fit `maxWidth`
function buildConstraintsExport(constraints, look, maxWidth) {
  const group = svgElement('g');
  const lineHeight = 20;
  const gap = 8;
  const charWidth = measureTextWidth('0123456789', look.family, look.size) / 10;
  const maxChars = Math.max(20, Math.floor(maxWidth / charWidth));

  let y = 0, width = 0;
  const addLine = (text, indent, weight = 'normal') => {
    group.appendChild(svgText(text, indent * charWidth, y + lineHeight / 2, { ...look, weight }));
    width = Math.max(width, indent * charWidth + measureTextWidth(text, look.family, look.size));
    y += lineHeight;
  };
  addLine(t('constraints.title'), 0, 'bold');
  constraints.forEach(constraint => {
    y += gap;
    formatConstraint(constraint, maxChars).forEach(line => addLine(line.text, line.indent));
  });
  return { group, width, height: y };
}

// Where the legend goes: 'right', 'left', 'top' or 'bottom' of everything else, or
// 'auto' for whichever of right and bottom gives the smaller picture.
// `bounds` and the result are { left, top, right, bottom }; `anchorTop` is the top of the tree.
function placeLegend(bounds, size, side, pad, anchorTop) {
  const gap = 2 * pad;
  const place = {
    right: () => ({ x: bounds.right + gap, y: anchorTop }),
    left: () => ({ x: bounds.left - gap - size.width, y: anchorTop }),
    top: () => ({ x: bounds.left, y: bounds.top - gap - size.height }),
    bottom: () => ({ x: bounds.left, y: bounds.bottom + gap })
  };
  const grown = ({ x, y }) => ({
    left: Math.min(bounds.left, x), top: Math.min(bounds.top, y),
    right: Math.max(bounds.right, x + size.width), bottom: Math.max(bounds.bottom, y + size.height)
  });
  const area = b => (b.right - b.left) * (b.bottom - b.top);
  if (side === 'auto') side = area(grown(place.right())) <= area(grown(place.bottom())) ? 'right' : 'bottom';
  const position = place[side]();
  return { position, bounds: grown(position) };
}

// Standalone SVG of the diagram. `options`:
//   svgNode, legendNode   the live diagram and legend
//   constraints           cross-tree constraints to write below the tree ([] for none)
//   legend                'auto' | 'right' | 'left' | 'top' | 'bottom' | 'none'
//   width                 fixed output width (the picture is scaled to fit), or null
export function buildExportSvg({ svgNode: svgEl, legendNode, constraints, legend: legendSide = 'auto', width: fixedWidth = null }) {
  const clone = svgEl.cloneNode(true);
  inlineStyles(svgEl, clone);
  clone.querySelector('#draggable').removeAttribute('transform');
  clone.removeAttribute('class');
  clone.removeAttribute('style');

  const pad = EXPORT_PADDING;
  const tree = svgEl.querySelector('#draggable').getBBox();
  let bounds = { left: tree.x, top: tree.y, right: tree.x + tree.width, bottom: tree.y + tree.height };
  const extras = [];

  if (constraints.length) {
    const sample = svgEl.querySelector('g.fme-node text');
    const style = getComputedStyle(sample);
    const block = buildConstraintsExport(constraints, { family: style.fontFamily, size: '13px', fill: style.fill }, Math.max(tree.width, 360));
    block.group.setAttribute('transform', `translate(${tree.x},${bounds.bottom + 2 * pad})`);
    extras.push(block.group);
    bounds.right = Math.max(bounds.right, tree.x + block.width);
    bounds.bottom += 2 * pad + block.height;
  }
  if (legendSide !== 'none') {
    const legend = buildLegendExport(legendNode);
    const placed = placeLegend(bounds, legend, legendSide, pad, tree.y);
    legend.group.setAttribute('transform', `translate(${placed.position.x},${placed.position.y})`);
    extras.push(legend.group);
    bounds = placed.bounds;
  }
  extras.forEach(el => clone.appendChild(el));

  const x = bounds.left - pad, y = bounds.top - pad;
  const naturalWidth = Math.ceil(bounds.right - bounds.left + 2 * pad);
  const naturalHeight = Math.ceil(bounds.bottom - bounds.top + 2 * pad);
  const width = fixedWidth ?? naturalWidth;
  const height = fixedWidth ? Math.ceil(naturalHeight * fixedWidth / naturalWidth) : naturalHeight;
  const background = getComputedStyle(svgEl).backgroundColor;
  // A background rect, since many viewers ignore the CSS background of the root
  clone.insertBefore(svgElement('rect', { x, y, width: naturalWidth, height: naturalHeight, fill: background }), clone.firstChild);
  clone.setAttribute('xmlns', SVG_NS);
  clone.setAttribute('viewBox', `${x} ${y} ${naturalWidth} ${naturalHeight}`);
  clone.setAttribute('width', width);
  clone.setAttribute('height', height);
  return { svg: clone, width, height, background, fitted: fixedWidth !== null };
}
