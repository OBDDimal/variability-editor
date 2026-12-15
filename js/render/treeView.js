import * as d3 from 'd3';
import { RECT_HEIGHT, HIGHLIGHT_SCALE, computeLayout, isIndicator, topOf, bottomOf } from './layout.js';
import { createTextMeasurer } from './measure.js';
import { arcPath } from './arcs.js';
import { t } from '../i18n/i18n.js';
import { showBadgeTooltip, hideBadgeTooltip, subtreeSize } from './badges.js';

// Moves of existing elements are animated unless the diagram is large
const ANIMATION_MS = 180;
const ANIMATION_MAX_NODES = 800;

// Larger diagrams are drawn only in and around the viewport, and further as it moves: the
// browser cannot keep up with styling and painting tens of thousands of elements
const CULL_ABOVE_NODES = 800;

// Space between neighbouring nodes and between levels
const SIBLING_DISTANCE = 25;
const LEVEL_DISTANCE = 100;

const MIN_ZOOM = 0.5; // labels stay readable
const MAX_ZOOM = 2;

// Draws a view tree (see viewTree.js) as SVG and owns zoom and pan.
// The SVG is created once. Every render() joins the visible nodes to the existing
// elements by path: new ones are added, gone ones removed, and elements whose
// geometry did not change are not touched.
//
// Interaction is reported through `handlers`; the view holds no model state:
//   onNodeClick(viewNode)             a feature was clicked (not after a drag)
//   onIndicatorClick(viewNode)        a hidden-siblings indicator was clicked
//   onNodeContextMenu(event, viewNode)
//   onCanvasContextMenu(event)
//   onCanvasClick()                   click on the background (not after a drag)
//   leftInset(): how much of the left edge is covered (the sidebar); views are centred beside it
export class TreeView {
  constructor(container, { handlers = {}, leftInset = () => 0 } = {}) {
    this.handlers = handlers;
    this.leftInset = leftInset;
    this.transform = d3.zoomIdentity;
    this.needsInitialView = true;
    this.viewRoot = null;
    this.drawn = null;        // the part of a large diagram that is drawn; null: all of it
    this.drawAll = false;     // for exports
    this.frame = 0;           // the pending redraw of a moved viewport
    this.hover = new Set();   // names highlighted while the mouse is over a constraint
    this.pinned = new Set();  // names highlighted until cleared
    this.search = new Set();  // names matching the search box (shown like hover)
    this.tentative = new Set(); // paths shown only temporarily (drawn faint)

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
      hideBadgeTooltip();
      if (!event.target.closest('g.fme-node')) handlers.onCanvasContextMenu?.(event);
    });
    this.svg.on('click', event => {
      if (!event.target.closest('g.fme-node, g.fme-indicator-node')) handlers.onCanvasClick?.();
    });

    // Reading the container size forces a browser layout, which is slow for big
    // diagrams, so it is read once and then only when the container changes size.
    this.size = { width: container.clientWidth || 800, height: container.clientHeight || 600 };
    this.resizeObserver = new ResizeObserver(() => {
      const width = container.clientWidth || 800;
      const height = container.clientHeight || 600;
      if (width === this.size.width && height === this.size.height) return;
      this.size = { width, height };
      if (this.viewRoot) this.render(this.viewRoot);
    });
    this.resizeObserver.observe(container);
  }

  destroy() {
    this.resizeObserver.disconnect();
    cancelAnimationFrame(this.frame);
    this.svg.remove();
  }

  get svgNode() {
    return this.svg.node();
  }

  // The next render fits the tree to the top (or left) of the viewport
  resetView() {
    this.needsInitialView = true;
  }

  // Pans and zooms so that the whole diagram is in view (never enlarging beyond 1:1). One too
  // big for that at the minimum zoom is shown from its root.
  // `bottomInset`: height covered by overlays at the bottom of the container
  fitToView({ bottomInset = 0 } = {}) {
    const { left, right, top, bottom } = this.bounds;
    const margin = 40;
    const inset = this.leftInset();
    const width = this.size.width - inset;
    const height = this.size.height - bottomInset;
    const k = Math.max(MIN_ZOOM, Math.min(1, (width - 2 * margin) / (right - left), (height - 2 * margin) / (bottom - top)));
    const centre = k * (right - left) > width - 2 * margin ? this.rootX : (left + right) / 2;
    this.setTransform(d3.zoomIdentity
      .translate(inset + width / 2 - k * centre, margin - k * top)
      .scale(k));
  }

  // Whether a node is drawn under `rect` (viewport coordinates), at its final position
  overlaps(rect) {
    const origin = this.svgNode.getBoundingClientRect();
    const t = this.transform;
    return this.nodes.some(d => (
      origin.left + t.applyX(d.x - d.extent / 2) < rect.right && origin.left + t.applyX(d.x + d.extent / 2) > rect.left
      && origin.top + t.applyY(topOf(d)) < rect.bottom && origin.top + t.applyY(bottomOf(d)) > rect.top
    ));
  }

  // Pan and zoom to `transform` (a d3 zoom transform); the next render keeps it
  setTransform(transform) {
    this.needsInitialView = false;
    this.svg.call(this.zoom.transform, transform);
  }

  // The element of a node; one of a large diagram that is out of view is brought into view
  nodeElement(viewNode) {
    const find = () => this.layers.nodes.selectAll('g.fme-node').filter(d => d.data === viewNode).node();
    const node = !find() && this.nodes.find(d => d.data === viewNode);
    if (node) {
      const { k } = this.transform;
      this.setTransform(d3.zoomIdentity
        .translate((this.size.width + this.leftInset()) / 2 - k * node.x, this.size.height / 2 - k * node.y)
        .scale(k));
      this.draw();
    }
    return find();
  }

  // `animate`: move existing elements smoothly (default: yes for small diagrams)
  // `force`: redraw everything even if nothing changed (used after interrupting animations)
  render(viewRoot, { animate, force = false } = {}) {
    this.viewRoot = viewRoot;
    const { width, height } = this.size;
    this.svg.attr('width', width).attr('height', height);

    const root = d3.hierarchy(viewRoot);
    const scaleOf = vn => (vn.model && this.pinned.has(vn.model.name) ? HIGHLIGHT_SCALE : 1);
    computeLayout(root, { levelDistance: LEVEL_DISTANCE, siblingDistance: SIBLING_DISTANCE, measureText: this.measureText, scaleOf });

    const nodes = root.descendants();
    this.rootX = root.x;
    this.bounds = {
      left: Math.min(...nodes.map(d => d.x - d.width * d.scale / 2)),
      right: Math.max(...nodes.map(d => d.x + d.width * d.scale / 2)),
      top: Math.min(...nodes.map(topOf)),
      bottom: Math.max(...nodes.map(bottomOf))
    };

    this.nodes = nodes;
    this.root = root;
    this.links = root.links().filter(l => !isIndicator(l.target) || l.target.data.indicator.type === 'gap');
    Object.assign(this, markersOf(root));
    const motion = animate ?? (!this.needsInitialView && nodes.length <= ANIMATION_MAX_NODES
      && !matchMedia('(prefers-reduced-motion: reduce)').matches);

    if (this.needsInitialView) { // before drawing, which depends on what is in view
      this.svg.call(this.zoom.transform, d3.zoomIdentity.translate((width + this.leftInset()) / 2, height * 0.1 + RECT_HEIGHT / 2));
      this.needsInitialView = false;
    }
    this.draw({ animate: motion && !force, force });
  }

  // The part of the diagram that is on screen, in its own coordinates
  viewport() {
    const { x, y, k } = this.transform;
    const { width, height } = this.size;
    return { left: -x / k, right: (width - x) / k, top: -y / k, bottom: (height - y) / k };
  }

  // Brings the elements in line with the layout; of a large diagram those in the viewport and
  // half its size around it
  draw(mode = { animate: false }) {
    if (!this.root) return;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.drawn = null;
    if (!this.drawAll && this.nodes.length > CULL_ABOVE_NODES) {
      const { left, right, top, bottom } = this.viewport();
      const x = (right - left) / 2, y = (bottom - top) / 2;
      this.drawn = { left: left - x, right: right + x, top: top - y, bottom: bottom + y };
    }
    const area = this.drawn;
    const inside = (left, top, right, bottom) => !area
      || (right >= area.left && left <= area.right && bottom >= area.top && top <= area.bottom);
    // a node with what hangs on it: its marker, badge or group arc
    const near = d => inside(d.x - d.extent / 2, topOf(d) - 8, d.x + d.extent / 2, bottomOf(d) + LEVEL_DISTANCE / 2);
    this.updateEdges(this.links.filter(({ source: a, target: b }) =>
      inside(Math.min(a.x, b.x), a.y, Math.max(a.x, b.x), b.y)), mode);
    this.updateNodes(this.nodes.filter(near), mode);
    this.updateMarkers(this.arcs.filter(a => near(a.parent)), this.markers.filter(near), mode);
    this.updateBadges(this.collapsed.filter(near), mode);
    this.applyHighlights();
  }

  // Redraws, once per frame, when the viewport leaves what is drawn
  follow() {
    if (!this.drawn || this.frame) return;
    const view = this.viewport();
    const { left, right, top, bottom } = this.drawn;
    if (view.left >= left && view.right <= right && view.top >= top && view.bottom <= bottom) return;
    this.frame = requestAnimationFrame(() => this.draw());
  }

  setupZoom() {
    const { svg, content } = this;
    const zoom = d3.zoom()
      .scaleExtent([MIN_ZOOM, MAX_ZOOM])
      // Wheel zooms; dragging the canvas with the left button pans. A press on a node, an
      // indicator or a badge does not, so that a click with a shaky hand stays a click.
      .filter(event => event.type === 'wheel' || (event.type === 'mousedown' && event.button === 0
        && !event.target.closest('g.fme-node, g.fme-indicator-node, .fme-badge')))
      .on('start', () => svg.classed('fme-grabbed', true).classed('fme-grabbable', false))
      .on('zoom', event => {
        content.attr('transform', event.transform);
        this.transform = event.transform;
        this.follow();
      })
      .on('end', () => svg.classed('fme-grabbed', false).classed('fme-grabbable', true));
    svg.call(zoom).on('dblclick.zoom', null);
    return zoom;
  }

  updateEdges(links, mode) {
    this.layers.edges.selectAll('line.fme-edge')
      .data(links, l => l.target.data.path)
      .join('line')
      .each(function (l) {
        const { source, target } = l;
        const geometry = [source.x, bottomOf(source), target.x, topOf(target)];
        const falseOptional = target.data.model?.attr?.includes('false-optional');
        setIfChanged(this, `${geometry}${falseOptional}`, () => {
          setAttributes(this, { x1: geometry[0], y1: geometry[1], x2: geometry[2], y2: geometry[3] }, mode.animate);
          this.setAttribute('class', 'fme-edge' + (falseOptional ? ' fme-edge-false-optional' : ''));
        }, mode.force);
      });
  }

  updateNodes(nodes, mode) {
    const { handlers } = this;
    this.layers.nodes.selectAll('g.node')
      .data(nodes, d => d.data.path)
      .join(enter => enter.append('g')
        .on('click', (event, d) => {
          if (isIndicator(d)) handlers.onIndicatorClick?.(d.data);
          else handlers.onNodeClick?.(d.data);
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
  updateMarkers(arcs, markers, mode) {
    this.layers.marks.selectAll('path.fme-group-arc')
      .data(arcs, a => a.parent.data.path)
      .join('path')
      .each(function ({ parent, kids, type }) {
        const path = arcPath(parent, kids, LEVEL_DISTANCE);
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
        const cx = d.x;
        const cy = topOf(d);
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
  updateBadges(collapsed, mode) {
    const badgeWidth = 32, badgeHeight = 20;
    this.layers.badges.selectAll('g.fme-badge')
      .data(collapsed, d => d.data.path)
      .join(enter => {
        const g = enter.append('g').attr('class', 'fme-badge')
          .on('mouseenter', function (event, d) {
            hideBadgeTooltip();
            showBadgeTooltip(this, d.data.model);
          })
          .on('mouseleave', hideBadgeTooltip);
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
          const y = bottomOf(d) + 16;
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

  // Highlight of the search matches, independent of hover and pinning
  setSearchMatches(featureNames) {
    this.search = new Set(featureNames);
    this.applyHighlights();
  }

  // Highlight that stays until clearPinned()
  pinHighlight(featureNames) {
    this.pinned = new Set(featureNames);
    this.hover = new Set();
    this.relayout();
  }

  clearPinned() {
    if (!this.pinned.size) return;
    this.pinned = new Set();
    this.relayout();
  }

  get hasPinned() {
    return this.pinned.size > 0;
  }

  relayout(options) {
    if (this.viewRoot) this.render(this.viewRoot, options);
    else this.applyHighlights();
  }

  // The paths drawn faint because they are only open temporarily; set before render()
  setTentative(paths) {
    this.tentative = paths;
  }

  applyHighlights() {
    const { pinned, tentative } = this;

    const hover = new Set([...this.hover, ...this.search]);
    const contains = (names, n) => names.has(n.name) || (n.children ?? []).some(c => contains(names, c));
    this.layers.nodes.selectAll('g.fme-node').each(function (d) {
      const name = d.data.model.name;
      this.classList.toggle('fme-hover', hover.has(name));
      this.classList.toggle('fme-pinned', pinned.has(name));
      this.classList.toggle('fme-tentative', tentative.has(d.data.path));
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
    const { hover, pinned, search, tentative } = this;
    this.hover = new Set();
    this.pinned = new Set();
    this.search = new Set();
    this.tentative = new Set();
    this.drawAll = true;
    this.relayout({ animate: false, force: true });
    try {
      return build();
    } finally {
      this.hover = hover;
      this.pinned = pinned;
      this.search = search;
      this.tentative = tentative;
      this.drawAll = false;
      this.relayout({ animate: false });
    }
  }

  // Pans (keeping the zoom) so the highlighted features are in view, each together with its
  // parent (the nearest drawn ancestor) so the context is never off screen
  // `bottomInset`: height covered by overlays at the bottom of the container
  // `avoid`: viewport rectangles of other overlays (the search box) that must not cover them
  focusHighlighted({ bottomInset = 0, avoid = [] } = {}) {
    const boxes = [];
    const wanted = new Set([...this.hover, ...this.pinned]);
    this.nodes.forEach(d => {
      if (!d.data.model || !wanted.has(d.data.model.name)) return;
      boxes.push(d);
      let parent = d.parent;
      while (parent && !parent.data.model) parent = parent.parent;
      if (parent) boxes.push(parent);
    });
    if (!boxes.length) return;
    const left = Math.min(...boxes.map(d => d.x - d.width * d.scale / 2));
    const right = Math.max(...boxes.map(d => d.x + d.width * d.scale / 2));
    const top = Math.min(...boxes.map(topOf));
    const bottom = Math.max(...boxes.map(bottomOf));
    const { k } = this.transform;
    const inset = this.leftInset();
    const view = { width: this.size.width - inset, height: this.size.height - bottomInset };
    const margin = 40;
    const inView = this.transform.applyX(left) >= inset + margin && this.transform.applyX(right) <= this.size.width - margin
      && this.transform.applyY(top) >= margin && this.transform.applyY(bottom) <= view.height - margin;
    const origin = this.svgNode.getBoundingClientRect();
    const covering = t => avoid.find(r => (
      origin.left + t.applyX(right) > r.left && origin.left + t.applyX(left) < r.right
      && origin.top + t.applyY(bottom) > r.top && origin.top + t.applyY(top) < r.bottom
    ));
    if (inView && !covering(this.transform)) return;
    let target = d3.zoomIdentity
      .translate(inset + view.width / 2 - k * (left + right) / 2, view.height / 2 - k * (top + bottom) / 2)
      .scale(k);
    const cover = covering(target);
    if (cover) target = d3.zoomIdentity.translate(target.x + cover.right + margin - (origin.left + target.applyX(left)), target.y).scale(k);
    this.svg.transition().duration(400).call(this.zoom.transform, target);
  }
}

// What decorates the laid-out tree: the group arcs, the features with a mandatory or
// optional marker and the collapsed ones, which get a badge
function markersOf(root) {
  const arcs = [], markers = [], collapsed = [];
  root.each(parent => {
    if (parent.data.collapsed) collapsed.push(parent);
    const kids = (parent.children ?? []).filter(c => !isIndicator(c));
    const type = kids[0]?.data.model.type;
    if ((type === 'or' || type === 'xor') && !isIndicator(parent) && kids.every(c => c.data.model.type === type)) {
      arcs.push({ parent, kids, type });
    } else {
      kids.filter(c => ['mandatory', 'optional'].includes(c.data.model.type)).forEach(c => markers.push(c));
    }
  });
  return { arcs, markers, collapsed };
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
  g.append('title').text(t('gap.title', { count, names: names.join(' › ') }));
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
