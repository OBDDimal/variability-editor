import { FeatureModel } from './model/featureModel.js';
import { parentOf } from './model/paths.js';
import { ViewState } from './state/viewState.js';
import { buildViewTree, walkViewTree } from './render/viewTree.js';
import { TreeView } from './render/treeView.js';
import { Legend } from './render/legend.js';
import { hideBadgeTooltip } from './render/badges.js';
import { ConstraintsPanel } from './ui/constraintsPanel.js';
import { showContextMenu, closeContextMenus } from './ui/contextMenu.js';
import { nodeMenu, canvasMenu, constraintMenu } from './ui/menus.js';
import { showRenameInput, closeRenameInput } from './ui/renameInput.js';
import { showToast } from './ui/toast.js';
import { applyTheme, currentTheme, THEMES } from './ui/theme.js';
import { exportSvg, exportPng, exportPdf } from './export/diagramExport.js';
import { buildExportSvg } from './export/svgBuilder.js';
import { openExportDialog, DEFAULT_EXPORT_SETTINGS } from './ui/exportDialog.js';

// Composition root: wires model, view state, diagram, legend and panels.
// All user actions go through the command methods below.
export class FeatureModelEditor {
  // `options.name` is the document name, used for exported file names.
  constructor(container, model, options = {}) {
    this.name = options.name ?? 'feature-model';
    this.model = model;
    this.abort = new AbortController(); // ends the listeners on the document
    this.view = new ViewState();
    this.exportSettings = DEFAULT_EXPORT_SETTINGS; // the options of the last export
    this.savedView = null; // view state and pan/zoom before focusFeatures()
    this.view.collapseDeeperThan(model.root, 1);

    this.treeView = new TreeView(container, {
      handlers: {
        onNodeDoubleClick: viewNode => this.toggleCollapsedIfInner(viewNode),
        onIndicatorClick: viewNode => this.expandIndicator(viewNode),
        onNodeContextMenu: (event, viewNode) => showContextMenu(event, nodeMenu(this, viewNode)),
        onCanvasContextMenu: event => showContextMenu(event, canvasMenu(this)),
        onCanvasClick: () => this.clearHighlight()
      }
    });
    this.legend = new Legend(container, { bottomInset: () => this.constraintsPanel.element.offsetHeight });
    this.constraintsPanel = new ConstraintsPanel(container, {
      onHover: names => this.treeView.highlight(names),
      onLeave: () => this.treeView.clearHighlights(),
      onContextMenu: (event, constraint) => showContextMenu(event, constraintMenu(this, constraint))
    });

    model.on('rename', ({ path, newPath }) => {
      this.view.rekey(path, newPath);
      this.savedView?.view.rekey(path, newPath);
      this.treeView.clearPinned(); // the highlighted names may be stale
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') this.escape(); }, { signal: this.abort.signal });
    model.on('change', () => {
      this.constraintsPanel.setConstraints(this.model.constraints);
      this.render();
    });
    this.constraintsPanel.setConstraints(model.constraints);
    this.render();
  }

  // Brings the diagram in line with model and view state. Only the visible part
  // of the tree is processed, and unchanged elements are left alone.
  render(options) {
    const viewRoot = buildViewTree(this.model.root, this.view);
    this.treeView.render(viewRoot, options);
    this.legend.update(viewRoot);
    this.legend.place(this.treeView.svgNode);
    this.legend.avoidOverlap(this.treeView);
    const visible = new Set();
    walkViewTree(viewRoot, ({ model }) => model && visible.add(model.name));
    this.constraintsPanel.setVisibleFeatures(visible);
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
  }

  // --- Commands ---

  toggleCollapsedIfInner(viewNode) {
    if (viewNode.model.children?.length) this.toggleCollapsed(viewNode.path);
  }

  toggleCollapsed(path) {
    this.view.toggleCollapsed(path);
    this.render();
  }

  hideSiblings(path, indices) {
    this.view.hideSiblings(parentOf(path), indices);
    this.render();
  }

  // Click on an indicator: show the hidden siblings, or expand the top elided level
  expandIndicator({ path, indicator }) {
    if (indicator.type === 'gap') this.view.elided.delete(indicator.firstPath);
    else this.view.unhideGroup(parentOf(path), indicator.groupIdx);
    this.render();
  }

  // Expands and unhides whatever is needed to show all the named features
  revealFeatures(names) {
    const paths = this.model.pathsOf(names);
    this.view.revealMinimal(this.model.root, [...paths.values()]);
    this.render();
    this.pinAndFocus(names, paths, { verb: 'Highlighted', hint: 'Click the background or press Esc to clear.' });
  }

  // Shows only the named features, their parents and what connects them; the rest is
  // folded away. exitFocus() restores the diagram as it was.
  focusFeatures(names) {
    const paths = this.model.pathsOf(names);
    if (!paths.size) return this.pinAndFocus(names, paths);
    this.savedView ??= { view: this.view.clone(), transform: this.treeView.transform };
    this.view.focusOn(this.model.root, [...paths.values()]);
    this.render({ animate: false });
    this.pinAndFocus(names, paths, { verb: 'Focused on', hint: 'Right-click the background for "Exit focus".', fit: true });
  }

  fitToView() {
    this.treeView.fitToView({ bottomInset: this.constraintsPanel.element.offsetHeight });
    this.legend.avoidOverlap(this.treeView);
  }

  // Unfolds everything and shows it all at once
  showAll() {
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
    const { view, transform } = this.savedView;
    this.view = view;
    this.savedView = null;
    this.treeView.clearPinned();
    this.treeView.setTransform(transform);
    this.render();
    showToast('Left the focused view.', { type: 'info' });
  }

  pinAndFocus(names, paths, { verb, hint, fit = false } = {}) {
    const found = names.filter(name => paths.has(name));
    this.treeView.pinHighlight(found);
    if (fit) this.fitToView();
    else this.treeView.focusHighlighted({ bottomInset: this.constraintsPanel.element.offsetHeight });
    const missing = names.filter(name => !paths.has(name));
    if (missing.length) showToast(`Not in the model: ${missing.join(', ')}.`, { type: 'error' });
    else showToast(`${verb} ${found.length} feature${found.length === 1 ? '' : 's'}. ${hint}`, { type: 'info' });
  }

  // Esc: clears the highlight, or leaves the focused view when there is none
  escape() {
    if (this.treeView.hasPinned) this.clearHighlight();
    else this.exitFocus();
  }

  clearHighlight() {
    this.treeView.clearPinned();
  }

  async copyText(text, what) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Copied ${what}.`);
    } catch {
      showToast('Copying is not allowed in this browser context.', { type: 'error' });
    }
  }

  resetView() {
    this.savedView = null;
    this.view.reset();
    this.view.collapseDeeperThan(this.model.root, 1);
    this.treeView.resetView();
    this.legend.resetPlacement();
    this.render();
  }

  get theme() {
    return currentTheme();
  }

  setTheme(theme) {
    applyTheme(theme);
  }

  rename(path, newName) {
    const oldName = this.model.get(path).name;
    this.model.rename(path, newName);
    showToast(`Feature "${oldName}" has been renamed to "${newName.trim()}".`);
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
      ? `"${name}" and its siblings now form ${type === 'or' ? 'an or' : 'an alternative'} group.`
      : `Feature "${name}" is now ${type}.`);
  }

  // File > Export as: asks for the options, then exports
  openExportDialog(format) {
    openExportDialog({
      format,
      settings: this.exportSettings,
      currentThemeLabel: THEMES.find(t => t.id === this.theme).label,
      onExport: ({ format: chosen, settings }) => {
        this.exportSettings = settings;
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
      if (filename) showToast(`Exported ${filename}.`);
    } catch (error) {
      console.error(error);
      showToast(`Export failed: ${error.message}`, { type: 'error' });
    }
  }
}

export function createEditor(container, modelData, options) {
  return new FeatureModelEditor(container, new FeatureModel(modelData), options);
}
