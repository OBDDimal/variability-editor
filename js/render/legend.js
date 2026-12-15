import legendHtml from './legend.html?raw';
import { fromHtml } from '../ui/template.js';
import { boxStyle } from '../ui/boxStyle.js';
import { EDGES, edgesAt, clamp } from './legendSnap.js';
import { walkViewTree } from './viewTree.js';

// The draggable legend. It lists only what occurs in the visible tree, and
// sits next to the tree until the user moves it. Dropped near a border it snaps flush
// to it (`.fme-snap-*` classes) at the position along the border where it was dropped,
// and stays there when the window is resized.
//   bottomInset(): height of what covers the bottom of the container (the constraints panel)
//   leftInset(): width of what covers its left edge (the sidebar)
//   onPlace(placement): the user dragged it; `placement` is what restore() takes
export class Legend {
  constructor(container, { bottomInset = () => 0, leftInset = () => 0, onPlace } = {}) {
    this.container = container;
    this.abort = new AbortController();
    this.bottomInset = bottomInset;
    this.leftInset = leftInset;
    this.onPlace = onPlace;
    this.element = document.createElement('div');
    this.element.id = 'fme-legend';
    this.element.append(fromHtml(legendHtml));
    container.appendChild(this.element);
    this.box = boxStyle(this.element);
    this.hints = new Map(EDGES.map(edge => {
      const hint = document.createElement('div');
      hint.className = `fme-snap-hint fme-snap-hint-${edge}`;
      container.appendChild(hint);
      return [edge, hint];
    }));
    this.enableDragging();
  }

  // The part of the container the legend can be placed in
  area() {
    const rect = this.container.getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height - this.bottomInset() };
  }

  // The CSS value for a distance from the left: the legend stays inside the container and
  // clear of the sidebar when those change, and goes back when there is room again
  leftValue(left) {
    return `max(var(--fme-sidebar-width, 0px), min(${left}px, 100% - ${this.element.offsetWidth}px))`;
  }

  // Snaps the legend flush to the given borders; it keeps its position along them
  snapTo(edges) {
    const area = this.area();
    const rect = this.element.getBoundingClientRect();
    const horizontal = edges.includes('left') || edges.includes('right');
    const vertical = edges.includes('top') || edges.includes('bottom');
    const left = clamp(rect.left - area.left, this.leftInset(), area.width - rect.width);
    const top = clamp(rect.top - area.top, 0, area.height - rect.height);
    EDGES.forEach(edge => this.element.classList.toggle(`fme-snap-${edge}`, edges.includes(edge)));
    this.box.set({ left: horizontal ? null : this.leftValue(left), top: vertical ? null : `${top}px` });
  }

  // Puts the legend where the user left it, as far as the window allows
  restore({ edges = [], left = 0, top = 0 }) {
    const area = this.area();
    const rect = this.element.getBoundingClientRect();
    this.box.clear();
    this.box.set({
      left: this.leftValue(clamp(left, this.leftInset(), area.width - rect.width)),
      top: `${clamp(top, 0, area.height - rect.height)}px`
    });
    this.element.dataset.placed = 'true';
    this.unsnap();
    if (edges.length) this.snapTo(edges);
  }

  unsnap() {
    EDGES.forEach(edge => this.element.classList.remove(`fme-snap-${edge}`));
  }

  // Shows the borders the legend would snap to; no argument hides the hints
  showHints(edges) {
    this.hints.forEach((hint, edge) => {
      hint.classList.toggle('fme-snap-hint-visible', !!edges);
      hint.classList.toggle('fme-snap-hint-active', !!edges?.includes(edge));
    });
  }

  enableDragging() {
    const legend = this.element;
    let isDragging = false, offsetX = 0, offsetY = 0, edges = [];
    legend.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      isDragging = true;
      edges = [];
      const rect = legend.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;
      legend.classList.add('fme-dragging');
      document.body.classList.add('fme-noselect');
    });
    const { signal } = this.abort;
    document.addEventListener('mousemove', e => {
      if (!isDragging) return;
      const area = this.area();
      this.unsnap();
      this.box.set({ left: this.leftValue(e.clientX - area.left - offsetX), top: `${e.clientY - area.top - offsetY}px` });
      legend.dataset.placed = 'true';
      const inset = this.leftInset();
      edges = edgesAt(e.clientX - area.left - inset, e.clientY - area.top, area.width - inset, area.height);
      this.showHints(edges);
    }, { signal });
    document.addEventListener('mouseup', () => {
      if (!isDragging) return;
      isDragging = false;
      this.showHints();
      if (edges.length) this.snapTo(edges);
      if (legend.dataset.placed) {
        const rect = legend.getBoundingClientRect();
        const area = this.area();
        this.onPlace?.({ edges, left: rect.left - area.left, top: rect.top - area.top });
      }
      legend.classList.remove('fme-dragging');
      document.body.classList.remove('fme-noselect');
    }, { signal });
  }

  destroy() {
    this.abort.abort();
    this.element.remove();
    this.hints.forEach(hint => hint.remove());
  }

  // Forget a user-chosen position; the next place() puts it next to the tree again
  resetPlacement() {
    delete this.element.dataset.placed;
    this.unsnap();
    this.box.clear();
  }

  // Moves the legend to the top right corner if it covers part of the diagram
  avoidOverlap(treeView) {
    if (!treeView.overlaps(this.element.getBoundingClientRect())) return;
    this.snapTo(['top', 'right']);
    this.element.dataset.placed = 'true';
  }

  // Puts the legend to the right of the tree, unless it was placed before
  place(svgNode) {
    const legend = this.element;
    if (legend.dataset.placed) return;
    const content = svgNode.querySelector('#draggable');
    const bbox = content.getBBox();
    const point = svgNode.createSVGPoint();
    point.x = bbox.x + bbox.width;
    point.y = bbox.y;
    const screen = point.matrixTransform(content.getScreenCTM());
    const area = this.area();
    const legendRect = legend.getBoundingClientRect();
    this.box.set({
      left: this.leftValue(clamp(screen.x - area.left + 100, this.leftInset(), area.width - legendRect.width)),
      top: `${clamp(screen.y - area.top, 0, area.height - legendRect.height)}px`
    });
    legend.dataset.placed = 'true';
  }

  // Shows the entries that occur in the visible part of the tree
  update(viewRoot) {
    const present = {
      mandatory: false, optional: false, or: false, xor: false, abstract: false,
      core: false, dead: false, 'false-optional': false
    };
    let visibleNodeCount = 0;
    walkViewTree(viewRoot, ({ model }) => {
      visibleNodeCount++;
      if (!model) return;
      if (model.type in present) present[model.type] = true;
      if (model.abstract === true) present.abstract = true;
      (model.attr ?? []).forEach(a => { if (a in present) present[a] = true; });
    });

    const rows = Array.from(this.element.querySelectorAll('[data-legend-type]'));
    const isShown = row => {
      const type = row.dataset.legendType;
      if (!present[type]) return false;
      // A lone root is always mandatory; the entry is noise then
      return !(type === 'mandatory' && visibleNodeCount === 1);
    };
    const nonBaseVisible = rows.filter(row => row.dataset.legendType !== 'base' && isShown(row)).length;
    rows.forEach(row => {
      const show = row.dataset.legendType === 'base' ? nonBaseVisible === 0 : isShown(row);
      row.classList.toggle('fme-hidden', !show);
    });

    // A separator is shown only between two visible entries, once per gap
    const visibleSibling = (el, next) => {
      const step = next ? 'nextElementSibling' : 'previousElementSibling';
      do el = el[step]; while (el && (!el.matches('[data-legend-type]') || el.classList.contains('fme-hidden')));
      return el;
    };
    let lastShownAfter = null;
    this.element.querySelectorAll('.fme-legend-sep').forEach(sep => {
      const before = visibleSibling(sep, false);
      const show = before && visibleSibling(sep, true) && before !== lastShownAfter;
      if (show) lastShownAfter = before;
      sep.classList.toggle('fme-hidden', !show);
    });
  }
}
