import { FeatureModel } from './model/featureModel.js';
import { PATH_SEP, childPath, parentOf } from './model/paths.js';
import { ViewState } from './state/viewState.js';
import { buildViewTree, walkViewTree } from './render/viewTree.js';
import { TreeView } from './render/treeView.js';
import { Legend } from './render/legend.js';
import { hideBadgeTooltip } from './render/badges.js';
import { FeatureSearch } from './ui/featureSearch.js';
import { ConstraintsPanel } from './ui/constraintsPanel.js';
import { showContextMenu, closeContextMenus } from './ui/contextMenu.js';
import { nodeMenu, canvasMenu, constraintMenu, featuresMenu } from './ui/menus.js';
import { showRenameInput, closeRenameInput } from './ui/renameInput.js';
import { showToast } from './ui/toast.js';
import { createSettings } from './storage/settings.js';
import { t } from './i18n/i18n.js';
import { applyTheme, currentTheme, themeOptions } from './ui/theme.js';
import { exportSvg, exportPng, exportPdf } from './export/diagramExport.js';
import { buildExportSvg } from './export/svgBuilder.js';
import { openExportDialog, DEFAULT_EXPORT_SETTINGS } from './ui/exportDialog.js';

// Composition root: wires model, view state, diagram, legend and panels.
// All user actions go through the command methods below.
export class FeatureModelEditor {
  // `options.name` is the document name, used for exported file names.
  // `options.view` restores a view state (ViewState.toData), `options.settings` holds the
  // configuration, `options.onViewChange` is called whenever the diagram was redrawn,
  // `options.leftInset()` tells how much of the container's left edge is covered.
  constructor(container, model, options = {}) {
    this.name = options.name ?? 'feature-model';
    this.model = model;
    this.abort = new AbortController(); // ends the listeners on the document
    this.settings = options.settings ?? createSettings(null);
    this.onViewChange = options.onViewChange;
    this.view = options.view ? ViewState.fromData(options.view) : new ViewState();
    this.exportSettings = { ...DEFAULT_EXPORT_SETTINGS, ...this.settings.get('export') }; // the options of the last export
    this.cursor = null; // path of the feature under keyboard control (it is pinned), or null
    this.tentative = new Set(); // paths drawn faint (see tentativePaths)
    this.temps = new Map(); // path -> how its children were folded before navigation opened them
    this.savedView = null; // view state and pan/zoom before focusFeatures()
    if (!options.view) this.view.collapseDeeperThan(model.root, 1);

    this.treeView = new TreeView(container, {
      leftInset: options.leftInset,
      handlers: {
        onNodeClick: viewNode => this.goTo(viewNode.path),
        onIndicatorClick: viewNode => this.expandIndicator(viewNode),
        onNodeContextMenu: (event, viewNode) => showContextMenu(event, nodeMenu(this, viewNode)),
        onCanvasContextMenu: event => showContextMenu(event, canvasMenu(this)),
        onCanvasClick: () => this.clearHighlight()
      }
    });
    this.legend = new Legend(container, {
      leftInset: options.leftInset,
      bottomInset: () => this.constraintsPanel.element.offsetHeight,
      onPlace: placement => this.settings.set('legend', placement)
    });
    this.constraintsPanel = new ConstraintsPanel(container, {
      onHover: names => this.highlight(names),
      onLeave: () => this.clearHover(),
      onContextMenu: (event, constraint) => showContextMenu(event, constraintMenu(this, constraint)),
      initial: this.settings.get('constraints') ?? {},
      onSettings: settings => this.settings.set('constraints', settings)
    });
    this.search = new FeatureSearch(container, {
      getFeatures: () => this.model.features(),
      onMatches: names => this.treeView.setSearchMatches(names),
      onSelect: name => this.goTo(this.model.pathsOf([name]).get(name)),
      includeAbstract: this.settings.get('includeAbstract', true),
      onIncludeAbstract: include => this.settings.set('includeAbstract', include)
    });

    model.on('rename', ({ path, newPath }) => {
      this.view.rekey(path, newPath);
      this.temps.clear();
      this.savedView?.view.rekey(path, newPath);
      this.clearHighlight(); // the highlighted names may be stale
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') this.escape();
      else if (this.cursor && !isTyping(e.target) && this.navigate(e)) e.preventDefault();
      else if (e.key.toLowerCase() === 'f' && (e.ctrlKey || e.metaKey) && !e.altKey) {
        e.preventDefault(); // instead of the browser's find
        this.search.focus();
      }
    }, { signal: this.abort.signal });
    model.on('change', () => {
      this.constraintsPanel.setConstraints(this.model.constraints);
      this.render();
      this.search.update();
    });
    this.constraintsPanel.setConstraints(model.constraints);
    this.render();
    const placement = this.settings.get('legend');
    if (placement) this.legend.restore(placement);
  }

  // The view state worth keeping, as plain data: without what navigation opened only
  // temporarily, and as it was before "Focus on features"
  persistentView() {
    if (this.savedView) return this.savedView.view.toData();
    const view = this.view.clone();
    for (const [path, snapshot] of this.temps) view.restoreAround(path, snapshot);
    return view.toData();
  }

  // Brings the diagram in line with model and view state. Only the visible part
  // of the tree is processed, and unchanged elements are left alone.
  render(options) {
    const viewRoot = buildViewTree(this.model.root, this.view);
    this.tentative = this.tentativePaths(viewRoot);
    this.treeView.setTentative(this.tentative);
    this.treeView.render(viewRoot, options);
    this.legend.update(viewRoot);
    this.legend.place(this.treeView);
    this.legend.avoidOverlap(this.treeView);
    const visible = new Set();
    walkViewTree(viewRoot, ({ model }) => model && visible.add(model.name));
    this.constraintsPanel.setVisibleFeatures(visible);
    this.onViewChange?.();
  }

  // The features that are on screen only because navigation opened them: those the diagram
  // would not show if every temporary opening were undone
  tentativePaths(viewRoot) {
    const tentative = new Set();
    if (!this.temps.size) return tentative;
    const original = this.view.clone();
    for (const [path, snapshot] of this.temps) original.restoreAround(path, snapshot);
    const shown = new Set();
    walkViewTree(buildViewTree(this.model.root, original), ({ model, path }) => model && shown.add(path));
    walkViewTree(viewRoot, ({ model, path }) => model && !shown.has(path) && tentative.add(path));
    return tentative;
  }

  // Removes the editor from its container and releases everything it registered
  destroy() {
    this.abort.abort();
    closeContextMenus();
    closeRenameInput();
    hideBadgeTooltip();
    this.treeView.destroy();
    this.legend.destroy();
    this.constraintsPanel.destroy();
    this.search.destroy();
  }

  // --- Commands ---

  // What a row of a table points at is highlighted while the mouse is over it
  highlight(names) {
    this.treeView.highlight(names);
  }

  clearHover() {
    this.treeView.clearHighlights();
  }

  // The context menu of some features, e.g. an atomic set
  showFeaturesMenu(event, names) {
    showContextMenu(event, featuresMenu(this, names));
  }

  // A feature is pinned when it and its children are shown for good: it is not faint, not
  // collapsed, and its children are not open only because navigation is on it
  isPinned(path) {
    return !this.tentative.has(path) && !this.view.isCollapsed(path) && !this.temps.get(path)?.collapsed;
  }

  // Pin: keeps what navigation opened for the feature (it, its path and its children), or
  // expands it if it is collapsed; the siblings and the rest stay temporary.
  // Unpin: collapses the feature.
  togglePin(path) {
    if (this.isPinned(path) || this.view.isCollapsed(path)) this.toggleCollapsed(path);
    else {
      this.keepVisible(path);
      this.render(); // it and its children are no longer tentative
    }
  }

  // The user acted on this feature, so it stays: whatever temporary opening shows it is
  // made permanent as far as the path to it goes (other features there fold back later)
  keepVisible(path) {
    this.temps.delete(path);
    for (let child = path, parent = parentOf(path); parent !== null; child = parent, parent = parentOf(parent)) {
      const snapshot = this.temps.get(parent);
      if (snapshot) this.view.keepChildVisible(this.model.root, parent, snapshot, this.model.get(child).name);
    }
  }

  toggleCollapsed(path) {
    this.keepVisible(path); // the user's own folding of this feature is permanent
    this.view.toggleCollapsed(path);
    this.render();
  }

  // `indices`: of the children of the parent of `path`; they are hidden with their subtrees folded
  hideSiblings(path, indices) {
    const parentPath = parentOf(path);
    const { children } = this.model.parent(path);
    const gone = indices.map(i => childPath(parentPath, children[i].name));
    const isGone = key => gone.some(p => key === p || key?.startsWith(p + PATH_SEP));
    this.temps.delete(parentPath); // the user's own hiding is permanent
    for (const key of this.temps.keys()) if (isGone(key)) this.temps.delete(key);
    if (isGone(this.cursor)) {
      this.keepVisible(parentPath);
      this.clearHighlight(); // the selected feature is hidden
    }
    this.view.foldChildren(this.model.root, parentPath, indices);
    this.view.hideSiblings(parentPath, indices, children.length);
    this.render();
  }

  // Shows the feature right below the root, the levels in between as dots
  collapseAbove(path) {
    this.temps.clear(); // the user's own folding is permanent
    this.view.collapseAbove(this.model.root, path);
    this.render();
  }

  // Whether there are levels between the root and the feature that are not elided
  canCollapseAbove(path) {
    for (let p = parentOf(path); p !== null && parentOf(p) !== null; p = parentOf(p)) {
      if (!this.view.isElided(p)) return true;
    }
    return false;
  }

  // Click on an indicator: show the hidden siblings, or expand the top elided level
  expandIndicator({ path, indicator }) {
    this.temps.clear();
    if (indicator.type === 'gap') this.view.elided.delete(indicator.firstPath);
    else this.view.unhideGroup(parentOf(path), indicator.groupIdx);
    this.render();
  }

  // Expands and unhides whatever is needed to show all the named features
  revealFeatures(names) {
    this.temps.clear();
    const paths = this.model.pathsOf(names);
    this.view.revealMinimal(this.model.root, [...paths.values()]);
    this.render();
    this.cursor = names.length === 1 ? paths.get(names[0]) ?? null : null;
    this.pinAndFocus(names, paths, { message: 'toast.highlighted' });
  }

  // Shows only the named features, their parents and what connects them; the rest is
  // folded away. exitFocus() restores the diagram as it was.
  focusFeatures(names) {
    const paths = this.model.pathsOf(names);
    if (!paths.size) return this.pinAndFocus(names, paths);
    this.temps.clear();
    this.savedView ??= { view: this.view.clone(), transform: this.treeView.transform };
    this.view.focusOn(this.model.root, [...paths.values()]);
    this.render({ animate: false });
    this.pinAndFocus(names, paths, { message: 'toast.focused', fit: true });
  }

  fitToView() {
    this.treeView.fitToView({ bottomInset: this.constraintsPanel.element.offsetHeight });
    this.legend.avoidOverlap(this.treeView);
  }

  // Unfolds everything and shows it all at once
  showAll() {
    this.temps.clear();
    this.savedView = null;
    this.view.reset();
    this.render({ animate: false });
    this.fitToView();
  }

  get isFocused() {
    return !!this.savedView;
  }

  exitFocus() {
    if (!this.savedView) return;
    this.temps.clear();
    const { view, transform } = this.savedView;
    this.view = view;
    this.savedView = null;
    this.clearHighlight();
    this.treeView.setTransform(transform);
    this.render();
    showToast(t('toast.leftFocus'), { type: 'info' });
  }

  pinAndFocus(names, paths, { message, fit = false, quiet = false } = {}) {
    const found = names.filter(name => paths.has(name));
    this.treeView.pinHighlight(found);
    if (fit) this.fitToView();
    else {
      this.treeView.focusHighlighted({
        bottomInset: this.constraintsPanel.element.offsetHeight,
        avoid: [this.search.element.getBoundingClientRect()]
      });
    }
    const missing = names.filter(name => !paths.has(name));
    if (quiet && !missing.length) return;
    if (missing.length) showToast(t('toast.notInModel', { names: missing.join(', ') }), { type: 'error' });
    else showToast(t(message, { count: found.length }), { type: 'info' });
  }

  // Esc: clears the highlight, or leaves the focused view when there is none
  escape() {
    if (this.treeView.hasPinned) this.clearHighlight();
    else this.exitFocus();
  }

  clearHighlight() {
    this.cursor = null;
    if (this.temps.size) {
      this.closeTemps(null);
      this.render();
    }
    this.treeView.clearPinned();
  }

  // --- Keyboard navigation ---
  // The cursor is the pinned feature. Up: parent, Down: first child, Left/Right: previous
  // or next sibling (with Ctrl: the first or last); whatever hides the target or its
  // children is unfolded. Shift+Tab goes back to the search box.
  // Returns whether the key was used.

  // Moves the cursor to the feature at `path` and shows it with its context: everything
  // above it is unfolded and so are its children and siblings (a highlighted
  // feature always shows its parent and children).
  goTo(path) {
    if (!path) return;
    const { root } = this.model;
    const name = this.model.get(path).name;
    this.closeTemps(path);
    this.cursor = path;
    // Everything opened below is temporary: remember how it was before (the first time)
    const opened = [];
    for (let p = parentOf(path); p !== null; p = parentOf(p)) opened.push(p);
    opened.push(path);
    for (const p of opened) if (!this.temps.has(p)) this.temps.set(p, this.view.snapshotAround(root, p));
    this.view.unfoldTo(root, path);
    this.view.unfoldAround(root, path); // the feature's children, and with its parent's children its siblings
    if (parentOf(path)) this.view.unfoldAround(root, parentOf(path));
    this.render();
    this.pinAndFocus([name], new Map([[name, path]]), { quiet: true });
  }

  // Folds back what navigation opened temporarily, except on the way to `path` (null: all)
  closeTemps(path) {
    for (const [key, snapshot] of this.temps) {
      if (path !== null && (key === path || path.startsWith(key + PATH_SEP))) continue;
      this.view.restoreAround(key, snapshot);
      this.temps.delete(key);
    }
  }

  navigate(e) {
    const { cursor } = this;
    const node = this.model.get(cursor);
    if (!node) return false;
    const parentPath = parentOf(cursor);
    const siblings = parentPath === null ? [] : this.model.get(parentPath).children;
    const at = siblings.findIndex(s => s.name === node.name);
    const target = {
      ArrowUp: () => parentPath,
      ArrowDown: () => node.children?.length ? childPath(cursor, node.children[0].name) : null,
      ArrowLeft: () => siblings[e.ctrlKey ? 0 : at - 1] && childPath(parentPath, siblings[e.ctrlKey ? 0 : at - 1].name),
      ArrowRight: () => {
        const next = siblings[e.ctrlKey ? siblings.length - 1 : at + 1];
        return next && childPath(parentPath, next.name);
      }
    }[e.key];
    if (e.key === 'Tab' && e.shiftKey) {
      this.search.focus();
      return true;
    }
    if (!target) return false;
    const path = target();
    this.goTo(path);
    return true;
  }

  // `message`: the key of the toast to show once the text is on the clipboard
  async copyText(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(t(message));
    } catch {
      showToast(t('toast.copyDenied'), { type: 'error' });
    }
  }

  resetView() {
    this.temps.clear();
    this.savedView = null;
    this.view.reset();
    this.view.collapseDeeperThan(this.model.root, 1);
    this.treeView.resetView();
    this.legend.resetPlacement();
    this.settings.set('legend', null);
    this.render();
  }

  get theme() {
    return currentTheme();
  }

  setTheme(theme) {
    applyTheme(theme);
    this.settings.set('theme', theme);
  }

  rename(path, newName) {
    const oldName = this.model.get(path).name;
    this.model.rename(path, newName);
    showToast(t('toast.renamed', { oldName, newName: newName.trim() }));
  }

  promptRename(viewNode) {
    const rect = this.treeView.nodeElement(viewNode)?.querySelector('rect').getBoundingClientRect();
    if (!rect) return;
    showRenameInput({
      rect,
      value: viewNode.model.name,
      validate: name => this.model.validateName(viewNode.path, name),
      onCommit: name => this.rename(viewNode.path, name)
    });
  }

  setType(path, type) {
    const name = this.model.get(path).name;
    this.model.setType(path, type);
    showToast(type === 'or' || type === 'xor'
      ? t(`toast.group.${type}`, { name })
      : t('toast.typeSet', { name, type: t(`type.${type}`) }));
  }

  // File > Export as: asks for the options, then exports
  openExportDialog(format) {
    openExportDialog({
      format,
      settings: this.exportSettings,
      currentThemeLabel: themeOptions().find(option => option.id === this.theme).label,
      onExport: ({ format: chosen, settings }) => {
        this.exportSettings = settings;
        this.settings.set('export', settings);
        this.exportDiagram(chosen, settings);
      }
    });
  }

  // Builds the export with the diagram in the state the options ask for (theme, fully
  // expanded, no highlights) and puts everything back at once. Only building needs that
  // state, so this is synchronous; saving the file happens afterwards.
  buildExport({ theme, expand, constraints, legend, fixedWidth, width }) {
    const original = { theme: this.theme, view: this.view };
    if (expand) {
      this.view = new ViewState();
      this.render({ animate: false });
    }
    applyTheme(theme || original.theme);
    try {
      return this.treeView.withoutHighlights(() => buildExportSvg({
        svgNode: this.treeView.svgNode,
        legendNode: this.legend.element,
        constraints: constraints ? this.model.constraints : [],
        legend,
        width: fixedWidth ? width : null
      }));
    } finally {
      applyTheme(original.theme);
      if (expand) {
        this.view = original.view;
        this.render({ animate: false });
      }
    }
  }

  async exportDiagram(format, options) {
    try {
      const built = this.buildExport(options);
      const exporter = { svg: exportSvg, png: exportPng, pdf: exportPdf }[format];
      const filename = await exporter(built, this.name);
      if (filename) showToast(t('toast.exported', { filename }));
    } catch (error) {
      console.error(error);
      showToast(t('toast.exportFailed', { message: error.message }), { type: 'error' });
    }
  }
}

function isTyping(target) {
  return target instanceof HTMLElement && target.matches('input, select, textarea, [contenteditable]');
}

export function createEditor(container, modelData, options) {
  return new FeatureModelEditor(container, new FeatureModel(modelData), options);
}
