import panelHtml from './constraintsPanel.html?raw';
import { fromHtml } from './template.js';
import { t } from '../i18n/i18n.js';
import { boxStyle } from './boxStyle.js';
import { createSearchBar, menuOption } from './searchBar.js';
import { Table } from './table.js';
import { constraintLabel, featureNamesIn } from '../model/constraints.js';
import { constraintMetrics, formatConstraint } from '../model/constraintFormat.js';

// The measures of a constraint, shown after its number and formula
const MEASURES = ['size', 'features', 'depth'];

const FILTERS = ['all', 'any-visible', 'all-visible', 'some-hidden'];

const FIXED_COLUMNS_WIDTH = 48 + 3 * 72 + 32; // px taken by the numeric columns and padding

// The constraint table at the bottom of the container: sortable by size, feature
// count and nesting depth, searchable and filterable, with optional line breaking.
//   onHover(featureNames) / onLeave()     highlight the features of the row under the mouse
//   onContextMenu(event, constraint)      right click on a row
//   initial, onSettings(settings)         { height, wrap, sort, filter } as the user left them
export class ConstraintsPanel {
  constructor(container, { onHover, onLeave, onContextMenu, initial = {}, onSettings }) {
    this.abort = new AbortController();
    this.rows = [];
    this.visible = null; // Set of visible feature names, or null when unknown
    this.onSettings = onSettings;
    this.search = '';
    this.filter = FILTERS.includes(initial.filter) ? initial.filter : 'all';
    this.wrap = initial.wrap ?? true;
    this.height = initial.height ?? null; // as set by dragging
    this.formatCache = new Map();

    this.element = document.createElement('div');
    this.element.id = 'fme-constraints-panel';
    this.element.className = 'fme-constraints-panel';
    this.element.append(fromHtml(panelHtml));
    this.addSearchBar();
    this.table = new Table({
      columns: [
        { key: 'index', title: '#', numeric: true, ascending: true },
        { key: 'label', title: t('constraints.column.label'), ascending: true, content: row => this.formulaText(row) },
        ...MEASURES.map(key => ({ key, title: t(`constraints.column.${key}`), hint: t(`constraints.column.${key}.hint`), numeric: true }))
      ],
      sort: initial.sort,
      onSort: () => this.storeSettings(),
      onHover: row => onHover(row.names),
      onLeave,
      onContextMenu: (event, row) => onContextMenu(event, row.raw),
      page: 100 // models can have thousands of constraints
    });
    this.table.element.classList.add('fme-constraints-table');
    this.element.querySelector('.fme-constraints-scroll').append(this.table.element);
    this.element.querySelector('.fme-constraints-wrap input').checked = this.wrap;
    container.appendChild(this.element);
    this.panelBox = boxStyle(this.element);
    this.containerBox = boxStyle(container);
    this.setHeight(this.height ? this.limitHeight(this.height) : this.element.offsetHeight);
    this.scroll = this.element.querySelector('.fme-constraints-scroll');
    this.countLabel = this.element.querySelector('.fme-constraints-count');

    this.charWidth = null;
    this.enableResizing();
    this.bindToolbar();
    this.resizeObserver = new ResizeObserver(() => { if (this.wrap) this.renderBody({ keep: true }); });
    this.resizeObserver.observe(this.scroll);
  }

  addSearchBar() {
    const options = FILTERS.map(id => menuOption({
      type: 'radio', name: 'fme-constraints-filter', value: id, text: t(`constraints.filter.${id}`), checked: id === this.filter
    }));
    const bar = createSearchBar({
      placeholder: t('constraints.searchPlaceholder'),
      label: t('constraints.searchLabel'),
      options: options.map(option => option.element),
      menuAbove: true,
      signal: this.abort.signal
    });
    bar.setFiltering(this.filter !== 'all');
    bar.input.addEventListener('input', () => {
      this.search = bar.input.value;
      this.renderBody();
    });
    options.forEach(({ input }) => input.addEventListener('change', () => {
      this.filter = input.value;
      bar.setFiltering(this.filter !== 'all');
      this.storeSettings();
      this.renderBody();
    }));
    this.element.querySelector('.fme-constraints-title').after(bar.element);
  }

  limitHeight(height) {
    return Math.max(90, Math.min(height, window.innerHeight * 0.7));
  }

  storeSettings() {
    const { height, wrap, filter } = this;
    const { sort } = this.table;
    this.onSettings?.({ height, wrap, sort, filter });
  }

  // The container gets the height as a CSS variable, so what sits above the panel
  // (the legend's bottom snap) can follow it
  setHeight(height) {
    this.panelBox.set({ height: `${height}px` });
    this.containerBox.set({ '--fme-panel-height': `${this.element.offsetHeight}px` }); // includes the border
  }

  destroy() {
    this.abort.abort();
    this.resizeObserver.disconnect();
    this.element.remove();
  }

  enableResizing() {
    const panel = this.element;
    const { signal } = this.abort;
    let isResizing = false, startY = 0, startHeight = 0;
    panel.querySelector('.fme-constraints-resize').addEventListener('mousedown', e => {
      isResizing = true;
      startY = e.clientY;
      startHeight = panel.offsetHeight;
      document.body.classList.add('fme-cursor-ns-resize');
      e.preventDefault();
    });
    document.addEventListener('mousemove', e => {
      if (!isResizing) return;
      const height = startHeight + startY - e.clientY;
      this.height = this.limitHeight(height);
      this.setHeight(this.height);
    }, { signal });
    document.addEventListener('mouseup', () => {
      if (isResizing) this.storeSettings();
      isResizing = false;
      document.body.classList.remove('fme-cursor-ns-resize');
    }, { signal });
  }

  bindToolbar() {
    const root = this.element;
    root.querySelector('.fme-constraints-wrap input').addEventListener('change', e => {
      this.wrap = e.target.checked;
      this.storeSettings();
      this.renderBody();
    });
  }

  setConstraints(constraints) {
    this.rows = constraints.map((raw, i) => ({
      raw,
      index: i + 1,
      label: constraintLabel(raw),
      names: featureNamesIn(raw),
      ...constraintMetrics(raw)
    }));
    this.formatCache.clear();
    this.renderBody();
  }

  // Names of the features currently shown in the diagram (for the visibility filters)
  setVisibleFeatures(names) {
    this.visible = names;
    if (this.filter !== 'all') this.renderBody({ keep: true });
  }

  matches(row) {
    const text = this.search.trim().toLowerCase();
    if (text && !text.split(/\s+/).every(word => row.label.toLowerCase().includes(word))) return false;
    if (this.filter === 'all' || !this.visible) return true;
    const shown = row.names.filter(name => this.visible.has(name)).length;
    if (this.filter === 'any-visible') return shown > 0;
    if (this.filter === 'all-visible') return shown === row.names.length;
    return shown < row.names.length;
  }

  // Characters that fit into the formula column
  maxChars() {
    if (!this.charWidth) {
      const ctx = document.createElement('canvas').getContext('2d');
      const style = getComputedStyle(this.table.element);
      ctx.font = `${style.fontSize} ${style.fontFamily}`;
      this.charWidth = ctx.measureText('0123456789').width / 10;
    }
    const available = (this.scroll.clientWidth || 600) - FIXED_COLUMNS_WIDTH;
    return Math.max(20, Math.floor(available / this.charWidth));
  }

  formulaText(row) {
    if (!this.wrap) return row.label;
    const maxChars = this.maxChars();
    const key = `${row.index}:${maxChars}`;
    if (!this.formatCache.has(key)) {
      const lines = formatConstraint(row.raw, maxChars);
      this.formatCache.set(key, lines.map(l => ' '.repeat(l.indent) + l.text).join('\n'));
    }
    return this.formatCache.get(key);
  }

  // `keep`: see Table.render
  renderBody({ keep = false } = {}) {
    const rows = this.rows.filter(row => this.matches(row));
    this.countLabel.textContent = this.rows.length
      ? (rows.length === this.rows.length ? t('constraints.count', { count: rows.length }) : t('constraints.countOf', { shown: rows.length, total: this.rows.length }))
      : '';
    this.table.render(rows, { empty: this.rows.length ? t('constraints.noMatch') : t('constraints.none'), keep });
  }
}
