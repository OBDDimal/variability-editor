import sidebarHtml from './sidebar.html?raw';
import { fromHtml } from './template.js';
import { boxStyle } from './boxStyle.js';
import { t } from '../i18n/i18n.js';
import { FactLabel } from './factLabel.js';
import { AnalysisPanel } from './analysisPanel.js';

const MIN_WIDTH = 180;
const MAX_WIDTH = 480; // and never more than MAX_SHARE of the window
const MAX_SHARE = 0.4;

const FACTS_TAB = 'fme-sidebar-tab-facts'; // greyed out until the fact label is computed
const ANALYSIS_TAB = 'fme-sidebar-tab-analysis';

// The tabbed sidebar over the left edge of the workspace: a rail with one button per tab, beside it the
// panel of the selected tab, resizable at its right edge. A click on the selected tab, or
// on the panel's collapse button, leaves only the rail. The width it covers is published on
// the container as --fme-sidebar-width and by `coveredWidth`.
//   onOpenFile(entry)                  a file of the file list was clicked
//   onRunAnalysis(section)             the analysis tab's button to run a section's analyses
//   countingTimeout                    in seconds, for the tab's message
//   onHoverFeatures(names), onLeaveFeatures(), onFeaturesMenu(event, names)
//                                      pointing at and right clicks on the analysis results
//   initial, onSettings(settings)      { open, tab, width, collapsed, hideZero, hideEmpty } as
//                                      the user left them; `collapsed` and `hideZero` are the
//                                      fact label's, `hideEmpty` the analysis tab's
export class Sidebar {
  constructor(container, {
    onOpenFile, onRunAnalysis, countingTimeout, onHoverFeatures, onLeaveFeatures, onFeaturesMenu, initial = {}, onSettings
  }) {
    this.abort = new AbortController();
    this.onOpenFile = onOpenFile;
    this.onSettings = onSettings;
    this.element = fromHtml(sidebarHtml).firstElementChild;
    this.tabs = [...this.element.querySelectorAll('[role="tab"]')];
    this.body = this.element.querySelector('.fme-sidebar-body');
    this.tab = this.tabs.some(tab => tab.id === initial.tab) ? initial.tab : this.tabs[0].id;
    this.open = initial.open ?? true;
    this.factsReady = false;
    this.running = new Set(); // sections of the analysis tab
    this.width = initial.width ?? null; // as set by dragging
    container.prepend(this.element);
    this.containerBox = boxStyle(container);
    this.resizeObserver = new ResizeObserver(() => this.publishWidth()); // the window limits it
    this.resizeObserver.observe(this.element);
    this.collapsed = initial.collapsed ?? [];
    this.hideZero = initial.hideZero ?? false;
    this.facts = new FactLabel(this.element.querySelector('#fme-sidebar-facts'), {
      collapsed: this.collapsed,
      onCollapsed: ids => {
        this.collapsed = ids;
        this.storeSettings();
      },
      hideZero: this.hideZero,
      onHideZero: hide => {
        this.hideZero = hide;
        this.storeSettings();
      },
      signal: this.abort.signal
    });
    this.hideEmpty = initial.hideEmpty ?? false;
    this.analysis = new AnalysisPanel(this.element.querySelector('#fme-sidebar-analysis'), {
      timeout: countingTimeout,
      onRun: onRunAnalysis,
      onHover: onHoverFeatures,
      onLeave: onLeaveFeatures,
      onContextMenu: onFeaturesMenu,
      hideEmpty: this.hideEmpty,
      onHideEmpty: hide => {
        this.hideEmpty = hide;
        this.storeSettings();
      },
      signal: this.abort.signal
    });
    this.bodyBox = boxStyle(this.body);
    if (this.width) this.bodyBox.set({ width: `${this.width}px` });
    this.bindTabs();
    this.enableResizing();
    this.show();
  }

  destroy() {
    this.abort.abort();
    this.resizeObserver.disconnect();
    this.containerBox.set({ '--fme-sidebar-width': null });
    document.body.classList.remove('fme-cursor-ew-resize', 'fme-noselect');
    this.element.remove();
  }

  get coveredWidth() {
    return this.element.offsetWidth;
  }

  publishWidth() {
    this.containerBox.set({ '--fme-sidebar-width': `${this.coveredWidth}px` });
  }

  storeSettings() {
    const { open, tab, width, collapsed, hideZero, hideEmpty } = this;
    this.onSettings?.({ open, tab, width, collapsed, hideZero, hideEmpty });
  }

  // The tab on screen: the chosen one, or the first while that one cannot be shown yet
  get shownTab() {
    return this.tab === FACTS_TAB && !this.factsReady ? this.tabs[0].id : this.tab;
  }

  // Applies `open`, `tab` and `factsReady`
  show() {
    this.body.hidden = !this.open;
    const facts = this.tabs.find(tab => tab.id === FACTS_TAB);
    facts.disabled = !this.factsReady;
    facts.title = this.factsReady ? t('facts.title') : t('facts.computing');
    this.element.querySelectorAll('.fme-file-facts').forEach(button => { button.disabled = !this.factsReady; });
    const shown = this.shownTab;
    this.tabs.forEach(tab => {
      const selected = tab.id === shown;
      tab.setAttribute('aria-selected', String(selected));
      tab.setAttribute('aria-expanded', String(selected && this.open));
      tab.tabIndex = selected ? 0 : -1;
      this.element.querySelector(`#${tab.getAttribute('aria-controls')}`).hidden = !selected;
    });
    this.publishWidth();
  }

  select(id, open) {
    this.tab = id;
    this.open = open;
    this.show();
    this.storeSettings();
  }

  bindTabs() {
    this.tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => this.select(tab.id, !(this.open && this.shownTab === tab.id)));
      tab.addEventListener('keydown', e => {
        const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
        if (!step) return;
        e.preventDefault();
        e.stopPropagation(); // the arrows also move through the diagram
        const next = this.tabs[(i + step + this.tabs.length) % this.tabs.length];
        if (next.disabled) return;
        this.select(next.id, this.open);
        next.focus();
      });
    });
    this.element.querySelectorAll('.fme-sidebar-collapse').forEach(button => button.addEventListener('click', () => {
      const shown = this.shownTab;
      this.select(this.tab, false);
      this.tabs.find(tab => tab.id === shown).focus();
    }));
  }

  enableResizing() {
    const { signal } = this.abort;
    let isResizing = false, startX = 0, startWidth = 0;
    this.element.querySelector('.fme-sidebar-resize').addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      isResizing = true;
      startX = e.clientX;
      startWidth = this.body.offsetWidth;
      document.body.classList.add('fme-cursor-ew-resize', 'fme-noselect');
      e.preventDefault();
    });
    document.addEventListener('mousemove', e => {
      if (!isResizing) return;
      const max = Math.min(MAX_WIDTH, window.innerWidth * MAX_SHARE);
      this.width = Math.round(Math.max(MIN_WIDTH, Math.min(startWidth + e.clientX - startX, max)));
      this.bodyBox.set({ width: `${this.width}px` });
      this.publishWidth();
    }, { signal });
    document.addEventListener('mouseup', () => {
      if (!isResizing) return;
      isResizing = false;
      document.body.classList.remove('fme-cursor-ew-resize', 'fme-noselect');
      this.storeSettings();
    }, { signal });
  }

  // The fact label is being computed anew
  resetFacts() {
    this.factsReady = false;
    this.show();
  }

  // Opens the sidebar with the fact label
  openFacts() {
    this.select(FACTS_TAB, true);
  }

  // Opens the sidebar with the analyses
  openAnalysis() {
    this.select(ANALYSIS_TAB, true);
  }

  // ModelAnalysis.snapshot of a section of the analysis tab; the tab shows a spinner while
  // any runs
  setAnalysis(section, snapshot) {
    this.analysis.set(section, snapshot);
    this.running[snapshot.state === 'running' ? 'add' : 'delete'](section);
    this.element.querySelector(`#${ANALYSIS_TAB}`).classList.toggle('fme-busy', this.running.size > 0);
  }

  // See FactLabel.set
  setFacts(facts) {
    this.facts.set(facts);
    if (this.factsReady) return;
    this.factsReady = true;
    this.show();
  }

  // `groups`: see fileGroups (io/fileGroups.js)
  setFiles(groups) {
    for (const { id, entries } of groups) {
      const list = this.element.querySelector(`[data-group="${id}"] ul`);
      list.replaceChildren(...(entries.length ? entries.map(entry => this.fileItem(entry)) : [emptyItem()]));
    }
  }

  fileItem(entry) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'fme-file';
    if (entry.factLabel) {
      button.classList.add('fme-file-facts');
      button.disabled = !this.factsReady;
    }
    button.title = t('files.download', { name: entry.name });
    const name = document.createElement('span');
    name.className = 'fme-file-name';
    name.textContent = entry.name;
    button.append(name);
    if (entry.stale) {
      const stale = document.createElement('span');
      stale.className = 'fme-file-stale';
      stale.textContent = t('files.stale');
      stale.title = t('files.staleHint');
      button.append(stale);
    }
    button.addEventListener('click', () => this.onOpenFile(entry));
    const item = document.createElement('li');
    item.append(button);
    return item;
  }
}

function emptyItem() {
  const item = document.createElement('li');
  item.className = 'fme-file-empty';
  item.textContent = t('files.empty');
  return item;
}
