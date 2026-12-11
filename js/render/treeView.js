import * as d3 from 'd3';
import { RECT_HEIGHT, HIGHLIGHT_SCALE, computeLayout, isIndicator } from './layout.js';
import { createTextMeasurer } from './measure.js';
import { arcPath } from './arcs.js';
import { showBadgeTooltip, subtreeSize } from './badges.js';

// Moves of existing elements are animated unless the diagram is large
const ANIMATION_MS = 180;
const ANIMATION_MAX_NODES = 800;

// Draws a view tree (see viewTree.js) as SVG and owns zoom and pan.
// The SVG is created once. Every render() joins the visible nodes to the existing
// elements by path: new ones are added, gone ones removed, and elements whose
// geometry did not change are not touched.
//
// Interaction is reported through `handlers`; the view holds no model state:
//   onNodeDoubleClick(viewNode)       a feature was double-clicked
//   onIndicatorClick(viewNode)        a hidden-siblings indicator was clicked
//   onNodeContextMenu(event, viewNode)
//   onCanvasContextMenu(event)
//   onCanvasClick()                   click on the background (not after a drag)
export class TreeView {
  constructor(container, { orientation = 'v', growX = 25, growY = 100, handlers = {} } = {}) {
    this.container = container;
    this.direction = orientation === 'h' ? 'h' : 'v';
    this.siblingDistance = growX;
    this.levelDistance = growY;
    this.handlers = handlers;
    this.transform = d3.zoomIdentity;
    this.needsInitialView = true;
    this.viewRoot = null;
    this.hover = new Set();   // names highlighted while the mouse is over a constraint
    this.pinned = new Set();  // names highlighted until cleared

    const measure = createTextMeasurer();
    const widths = new Map();
    this.measureText = label => {
      if (!widths.has(label)) widths.set(label, measure(label));
      return widths.get(label);
    };

    this.svg = d3.select(container).append('svg')
      .classed('fme-main-svg', true)
      .classed('fme-grabbable', true);
    this.content = this.svg.append('g').attr('id', 'draggable');
    this.layers = Object.fromEntries(['edges', 'nodes', 'marks', 'badges'].map(
      name => [name, this.content.append('g').attr('class', `fme-layer-${name}`)]
    ));
    this.zoom = this.setupZoom();
    this.svg.on('contextmenu', event => {
      if (!event.target.closest('g.fme-node')) handlers.onCanvasContextMenu?.(event);
    });
    this.svg.on('click', event => {
      if (!event.target.closest('g.fme-node, g.fme-indicator-node')) handlers.onCanvasClick?.();
    });

    // Reading the container size forces a browser layout, which is slow for big
    // diagrams, so it is read once and then only when the container changes size.
    this.size = { width: container.clientWidth || 800, height: container.clientHeight || 600 };
    new ResizeObserver(() => {
      const width = container.clientWidth || 800;
      const height = container.clientHeight || 600;
      if (width === this.size.width && height === this.size.height) return;
      this.size = { width, height };
      if (this.viewRoot) this.render(this.viewRoot);
    }).observe(container);
  }

  get svgNode() {
    return this.svg.node();
  }

  // The next render fits the tree to the top (or left) of the viewport
  resetView() {
    this.needsInitialView = true;
  }

  // Pan and zoom to `transform` (a d3 zoom transform); the next render keeps it
  setTransform(transform) {
    this.needsInitialView = false;
    this.svg.call(this.zoom.transform, transform);
  }

  nodeElement(viewNode) {
    return this.layers.nodes.selectAll('g.fme-node').filter(d => d.data === viewNode).node();
  }

  // `animate`: move existing elements smoothly (default: yes for small diagrams)
  // `force`: redraw everything even if nothing changed (used after interrupting animations)
  render(viewRoot, { animate, force = false } = {}) {
    this.viewRoot = viewRoot;
    const { direction, levelDistance, siblingDistance } = this;
    const { width, height } = this.size;
    if (this.svg.attr('width') != width) this.svg.attr('width', width);
    if (this.svg.attr('height') != height) this.svg.attr('height', height);

    const root = d3.hierarchy(viewRoot);
    const scaleOf = vn => (vn.model && this.pinned.has(vn.model.name) ? HIGHLIGHT_SCALE : 1);
    computeLayout(root, { direction, levelDistance, siblingDistance, measureText: this.measureText, scaleOf });

    const nodeCount = root.descendants().length;
    const motion = animate ?? (!this.needsInitialView && nodeCount <= ANIMATION_MAX_NODES
      && !matchMedia('(prefers-reduced-motion: reduce)').matches);
    const mode = { animate: motion && !force, force };
    this.updateEdges(root, mode);
    this.updateNodes(root, mode);
    this.updateMarkers(root, mode);
    this.updateBadges(root, mode);

    this.applyHighlights();

    if (this.needsInitialView) {
      const start = direction === 'v'
        ? [width / 2, height * 0.1 + RECT_HEIGHT / 2]
        : [width * 0.1 + root.width / 2, height / 2];
      this.svg.call(this.zoom.transform, d3.zoomIdentity.translate(...start));
      this.needsInitialView = false;
    }
  }

  setupZoom() {
    const { svg, content } = this;
    const zoom = d3.zoom()
      .scaleExtent([0.5, 2])
      // Wheel zooms; dragging with the left button pans, also when it starts on a node.
      // (d3-zoom swallows the click that ends a drag.)
      .filter(event => event.type === 'wheel' || (event.type === 'mousedown' && event.button === 0))
      .on('start', () => svg.classed('fme-grabbed', true).classed('fme-grabbable', false))
      .on('zoom', event => {
        content.attr('transform', event.transform);
        this.transform = event.transform;
      })
      .on('end', () => svg.classed('fme-grabbed', false).classed('fme-grabbable', true));
    svg.call(zoom).on('dblclick.zoom', null);
    return zoom;
  }

  updateEdges(root, mode) {
    const vertical = this.direction === 'v';
    this.layers.edges.selectAll('line.fme-edge')
      .data(root.links().filter(l => !isIndicator(l.target) || l.target.data.indicator.type === 'gap'), l => l.target.data.path)
      .join('line')
      .each(function (l) {
        const { source, target } = l;
        const geometry = vertical
          ? [source.x, source.y + RECT_HEIGHT * source.scale / 2, target.x, target.y - RECT_HEIGHT * target.scale / 2]
          : [source.x + source.width * source.scale / 2, source.y, target.x - target.width * target.scale / 2, target.y];
        const falseOptional = target.data.model?.attr?.includes('false-optional');
        setIfChanged(this, `${geometry}${falseOptional}`, () => {
          setAttributes(this, { x1: geometry[0], y1: geometry[1], x2: geometry[2], y2: geometry[3] }, mode.animate);
          this.setAttribute('class', 'fme-edge' + (falseOptional ? ' fme-edge-false-optional' : ''));
        }, mode.force);
      });
  }

  updateNodes(root, mode) {
    const { handlers } = this;
    this.layers.nodes.selectAll('g.node')
      .data(root.descendants(), d => d.data.path)
      .join(enter => enter.append('g')
        .on('click', (event, d) => {
          if (isIndicator(d)) handlers.onIndicatorClick?.(d.data);
        })
        .on('dblclick', (event, d) => {
          if (!isIndicator(d)) handlers.onNodeDoubleClick?.(d.data);
        })
        .on('contextmenu', (event, d) => {
          if (!isIndicator(d)) handlers.onNodeContextMenu?.(event, d.data);
        }))
      .each(function (d) {
        const g = d3.select(this);
        const indicator = d.data.indicator;
        const model = d.data.model;
        const attr = model?.attr ?? [];
        // Content and position are tracked separately: a move must not redraw the node
        const content = indicator
          ? [indicator.type, indicator.count].join()
          : [d.width, d.label, model.abstract, attr.join('|')].join();
        setIfChanged(this, content, () => {
          if (indicator) drawIndicator(g, indicator);
          else drawFeature(g, d);
        }, mode.force, '__content');
        setIfChanged(this, `${d.x},${d.y}`, () => {
          setAttributes(this, { transform: `translate(${d.x},${d.y})` }, mode.animate);
        }, mode.force, '__position');
      });
  }

  // Group arcs and mandatory/optional markers, above the nodes
  updateMarkers(root, mode) {
    const { direction, levelDistance } = this;
    const arcs = [];
    const markers = [];
    root.each(parent => {
      const kids = (parent.children ?? []).filter(c => !isIndicator(c));
      const type = kids[0]?.data.model.type;
      if ((type === 'or' || type === 'xor') && !isIndicator(parent) && kids.every(c => c.data.model.type === type)) {
        arcs.push({ parent, kids, type });
      } else {
        kids.filter(c => ['mandatory', 'optional'].includes(c.data.model.type)).forEach(c => markers.push(c));
      }
    });

    this.layers.marks.selectAll('path.fme-group-arc')
      .data(arcs, a => a.parent.data.path)
      .join('path')
      .each(function ({ parent, kids, type }) {
        const path = arcPath(parent, kids, direction, levelDistance);
        setIfChanged(this, path + type, () => {
          setAttributes(this, { d: path }, mode.animate);
          this.setAttribute('class', 'fme-group-arc ' + (type === 'or' ? 'fme-or-group-arc' : 'fme-alt-group-arc'));
        }, mode.force);
      });

    this.layers.marks.selectAll('circle.fme-marker')
      .data(markers, d => d.data.path)
      .join(enter => enter.append('circle').attr('r', 6))
      .each(function (d) {
        const model = d.data.model;
        const cx = direction === 'v' ? d.x : d.x - d.width * d.scale / 2;
        const cy = direction === 'v' ? d.y - RECT_HEIGHT * d.scale / 2 : d.y;
        const cls = model.type === 'mandatory'
          ? 'fme-marker fme-mandatory-marker'
          : 'fme-marker fme-optional-marker' + (model.attr?.includes('false-optional') ? ' fme-false-optional' : '');
        setIfChanged(this, `${cx},${cy},${cls}`, () => {
          setAttributes(this, { cx, cy }, mode.animate);
          this.setAttribute('class', cls);
        }, mode.force);
      });
  }

  // Badge with the number of hidden descendants below each collapsed node
  updateBadges(root, mode) {
    const badgeWidth = 32, badgeHeight = 20;
    const collapsed = root.descendants().filter(d => d.data.collapsed);
    this.layers.badges.selectAll('g.fme-badge')
      .data(collapsed, d => d.data.path)
      .join(enter => {
        const g = enter.append('g').attr('class', 'fme-badge')
          .on('mouseenter', function (event, d) {
            d3.selectAll('.badge-tooltip').remove();
            showBadgeTooltip(this, d.data.model);
          })
          .on('mouseleave', () => d3.selectAll('.badge-tooltip').remove());
        g.append('rect')
          .attr('x', -badgeWidth / 2).attr('y', -badgeHeight / 2)
          .attr('width', badgeWidth).attr('height', badgeHeight)
          .attr('class', 'fme-badge-rect');
        g.append('text').attr('y', 6).attr('class', 'fme-badge-text');
        return g;
      })
      .each(function (d) {
        const total = subtreeSize(d.data.model);
        setIfChanged(this, `${d.x},${d.y},${d.scale},${total}`, () => {
          const y = d.y + RECT_HEIGHT * d.scale / 2 + 16;
          setAttributes(this, { transform: `translate(${d.x},${y})` }, mode.animate);
          this.querySelector('text').textContent = total;
        }, mode.force);
      });
  }

  // --- Highlighting ---
  // Hover: blue glow, no layout change. Pinned: red border and drawn HIGHLIGHT_SCALE
  // times larger; the layout makes room, so pinning re-renders. Collapsed nodes that
  // hide a highlighted feature show it on their badge.

  // Temporary highlight, for as long as the mouse is over something that refers to features
  highlight(featureNames) {
    this.hover = new Set(featureNames);
    this.applyHighlights();
  }

  clearHighlights() {
    this.hover = new Set();
    this.applyHighlights();
  }

  // Highlight that stays until clearPinned()
  pinHighlight(featureNames) {
    this.pinned = new Set(featureNames);
    this.hover = new Set();
    this.relayout();
  }

  clearPinned() {
    if (!this.pinned.size) return false;
    this.pinned = new Set();
    this.relayout();
    return true;
  }

  get hasPinned() {
    return this.pinned.size > 0;
  }

  relayout(options) {
    if (this.viewRoot) this.render(this.viewRoot, options);
    else this.applyHighlights();
  }

  applyHighlights(visible = true) {
    const hover = visible ? this.hover : new Set();
    const pinned = visible ? this.pinned : new Set();
    const contains = (names, n) => names.has(n.name) || (n.children ?? []).some(c => contains(names, c));
    this.layers.nodes.selectAll('g.fme-node').each(function (d) {
      const name = d.data.model.name;
      this.classList.toggle('fme-hover', hover.has(name));
      this.classList.toggle('fme-pinned', pinned.has(name));
      if (hover.has(name) || pinned.has(name)) this.parentNode.appendChild(this); // draw above its neighbours
    });
    this.layers.badges.selectAll('g.fme-badge').each(function (d) {
      this.classList.toggle('fme-hover', contains(hover, d.data.model));
      this.classList.toggle('fme-pinned', contains(pinned, d.data.model));
    });
  }

  // Runs `build` with all highlights off and animations settled (for exports, which
  // must contain neither highlights nor half-moved elements)
  withoutHighlights(build) {
    const { hover, pinned } = this;
    this.hover = new Set();
    this.pinned = new Set();
    this.relayout({ animate: false, force: true });
    try {
      return build();
    } finally {
      this.hover = hover;
      this.pinned = pinned;
      this.relayout({ animate: false });
    }
  }

  // Pans (keeping the zoom) so the highlighted features are in view
  // `bottomInset`: height covered by overlays at the bottom of the container
  focusHighlighted({ bottomInset = 0 } = {}) {
    const boxes = [];
    const wanted = new Set([...this.hover, ...this.pinned]);
    this.layers.nodes.selectAll('g.fme-node').each(d => {
      if (wanted.has(d.data.model.name)) boxes.push(d);
    });
    if (!boxes.length) return;
    const left = Math.min(...boxes.map(d => d.x - d.width * d.scale / 2));
    const right = Math.max(...boxes.map(d => d.x + d.width * d.scale / 2));
    const top = Math.min(...boxes.map(d => d.y - RECT_HEIGHT * d.scale / 2));
    const bottom = Math.max(...boxes.map(d => d.y + RECT_HEIGHT * d.scale / 2));
    const { k } = this.transform;
    const view = { width: this.size.width, height: this.size.height - bottomInset };
    const margin = 40;
    const inView = this.transform.applyX(left) >= margin && this.transform.applyX(right) <= view.width - margin
      && this.transform.applyY(top) >= margin && this.transform.applyY(bottom) <= view.height - margin;
    if (inView) return;
    const target = d3.zoomIdentity
      .translate(view.width / 2 - k * (left + right) / 2, view.height / 2 - k * (top + bottom) / 2)
      .scale(k);
    this.svg.transition().duration(400).call(this.zoom.transform, target);
  }
}

// Runs `apply` unless the element was last updated with the same signature.
// `key` allows several independent signatures per element.
function setIfChanged(el, signature, apply, force = false, key = '__signature') {
  if (!force && el[key] === signature) return;
  el[key] = signature;
  apply();
}

// Sets attributes, as a short transition if the element is already on screen.
// Without `animate`, a running transition on the element is cancelled first.
function setAttributes(el, attrs, animate) {
  const selection = d3.select(el);
  if (animate && el.__placed) {
    const t = selection.transition().duration(ANIMATION_MS).ease(d3.easeCubicOut);
    for (const [name, value] of Object.entries(attrs)) t.attr(name, value);
    return;
  }
  selection.interrupt();
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  el.__placed = true;
}

function drawFeature(g, d) {
  const model = d.data.model;
  const attr = model.attr ?? [];
  g.attr('class', 'node fme-node' + (model.abstract ? ' fme-abstract' : ''));
  g.selectAll('*').remove();
  // The body is what scales when the node is highlighted
  const body = g.append('g').attr('class', 'fme-node-body');
  if (d.label !== model.name) body.append('title').text(model.name);
  body.append('rect')
    .attr('width', d.width)
    .attr('height', RECT_HEIGHT)
    .attr('x', -d.width / 2)
    .attr('y', -RECT_HEIGHT / 2)
    .attr('rx', 6)
    .attr('ry', 6);
  body.append('text')
    .attr('dy', 5)
    .attr('text-anchor', 'middle')
    .attr('font-family', 'inherit')
    .attr('class', [attr.includes('dead') && 'fme-node-dead', attr.includes('core') && 'fme-node-core'].filter(Boolean).join(' '))
    .text(d.label);
}

// Elided levels: three vertical dots on the edge; click expands the top level
function drawGap(g, { count, names }) {
  g.attr('class', 'node fme-indicator-node fme-noselect fme-gap-indicator');
  g.selectAll('*').remove();
  g.append('title').text(`${count} level${count === 1 ? '' : 's'} not shown: ${names.join(' › ')}. Click to expand.`);
  g.append('rect').attr('class', 'fme-gap-hit').attr('x', -RECT_HEIGHT / 2).attr('y', -RECT_HEIGHT / 2)
    .attr('width', RECT_HEIGHT).attr('height', RECT_HEIGHT);
  [-8, 0, 8].forEach(y => g.append('circle').attr('cy', y).attr('r', 2.2));
  g.append('text').attr('x', 11).attr('dy', '0.35em').text(count);
}

function drawIndicator(g, { type, count, names }) {
  if (type === 'gap') return drawGap(g, { count, names });
  const label = count > 9 ? '9+' : count;
  const half = RECT_HEIGHT / 2;
  g.attr('class', 'node fme-indicator-node fme-noselect ' + (type === 'diamond' ? 'fme-hidden-between-indicator' : 'fme-hidden-siblings-indicator'));
  g.selectAll('*').remove();
  if (type === 'diamond') {
    g.append('polygon').attr('points', `0,${-half} ${half},0 0,${half} ${-half},0`);
    g.append('text').attr('text-anchor', 'middle').attr('dy', '0.35em').text(label);
    return;
  }
  const sign = type === 'left' ? 1 : -1; // arrow points away from the visible siblings
  g.append('polygon').attr('points', `${-sign * half},0 ${sign * half},${-half} ${sign * half},${half}`);
  g.append('text').attr('x', sign * 0.4 * half).attr('text-anchor', 'middle').attr('dy', '0.35em').text(label);
}
