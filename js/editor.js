import { FeatureModel } from './model/featureModel.js';
import { parentOf } from './model/paths.js';
import { ViewState } from './state/viewState.js';
import { buildViewTree } from './render/viewTree.js';
import { TreeView } from './render/treeView.js';
import { Legend } from './render/legend.js';
import { ConstraintsPanel } from './ui/constraintsPanel.js';
import { showContextMenu } from './ui/contextMenu.js';
import { nodeMenu, canvasMenu, constraintMenu } from './ui/menus.js';
import { walkViewTree } from './render/viewTree.js';
import { showRenameInput } from './ui/renameInput.js';
import { showToast } from './ui/toast.js';
import { applyTheme } from './ui/theme.js';
import { exportSvg, exportPng } from './export/diagramExport.js';

// Composition root: wires model, view state, diagram, legend and panels.
// All user actions go through the command methods below, so there is one
// place to observe or intercept them.
export class FeatureModelEditor {
  // model: FeatureModel; options: { orientation: 'v' | 'h', growX, growY }
  constructor(container, model, options = {}) {
    this.container = container;
    this.model = model;
    this.view = new ViewState();
    this.savedView = null; // view state and pan/zoom before focusFeatures()
    this.view.collapseDeeperThan(model.root, 1);
    this.theme = 'kandinsky';

    this.treeView = new TreeView(container, {
      ...options,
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
    document.addEventListener('keydown', e => { if (e.key === 'Escape') this.escape(); });
    model.on('change', () => {
      this.constraintsPanel.setConstraints(this.model.constraints);
      this.render();
    });
    this.constraintsPanel.setConstraints(model.constraints);
    this.render();
  }

  // Brings the diagram in line with model and view state. Only the visible part
  // of the tree is processed, and unchanged elements are left alone.
  render() {
    const viewRoot = buildViewTree(this.model.root, this.view);
    this.treeView.render(viewRoot);
    this.legend.update(viewRoot);
    this.legend.place(this.treeView.svgNode);
    const visible = new Set();
    walkViewTree(viewRoot, ({ model }) => model && visible.add(model.name));
    this.constraintsPanel.setVisibleFeatures(visible);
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
    if (indicator.type === 'gap') {
      this.view.elided.delete(indicator.firstPath);
      this.render();
    } else {
      this.unhideGroup(path, indicator.groupIdx);
    }
  }

  unhideGroup(indicatorPath, groupIdx) {
    this.view.unhideGroup(parentOf(indicatorPath), groupIdx);
    this.render();
  }

  // Expands and unhides whatever is needed to show all the named features
  revealFeatures(names) {
    const paths = this.model.pathsOf(names);
    this.view.revealMinimal(this.model.root, [...paths.values()]);
    this.render();
    this.pinAndFocus(names, paths);
  }

  // Shows only the named features, their parents and what connects them; the rest is
  // folded away. exitFocus() restores the diagram as it was.
  focusFeatures(names) {
    const paths = this.model.pathsOf(names);
    if (!paths.size) return this.pinAndFocus(names, paths);
    this.savedView ??= { view: this.view.clone(), transform: this.treeView.transform };
    this.view.focusOn(this.model.root, [...paths.values()]);
    this.treeView.resetView();
    this.render();
    this.pinAndFocus(names, paths, 'Focused on');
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

  pinAndFocus(names, paths, verb = 'Highlighted') {
    const found = names.filter(name => paths.has(name));
    this.treeView.pinHighlight(found);
    this.treeView.focusHighlighted({ bottomInset: this.constraintsPanel.element.offsetHeight });
    const missing = names.filter(name => !paths.has(name));
    if (missing.length) showToast(`Not in the model: ${missing.join(', ')}.`, { type: 'error' });
    else {
      const hint = verb === 'Focused on' ? 'Right-click the background for "Exit focus".' : 'Click the background or press Esc to clear.';
      showToast(`${verb} ${found.length} feature${found.length === 1 ? '' : 's'}. ${hint}`, { type: 'info' });
    }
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

  setTheme(theme) {
    this.theme = theme;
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

  async exportDiagram(format, withLegend) {
    const source = {
      svgNode: this.treeView.svgNode,
      legendNode: this.legend.element,
      constraints: this.model.constraints,
      withLegend
    };
    try {
      // The files are built synchronously, so highlights are off only for that moment
      const exporting = this.treeView.withoutHighlights(() => (format === 'png' ? exportPng(source) : exportSvg(source)));
      const filename = await exporting;
      showToast(`Exported ${filename}.`);
    } catch (error) {
      showToast(`Export failed: ${error.message}`, { type: 'error' });
    }
  }
}

export function createEditor(container, modelData, options) {
  return new FeatureModelEditor(container, new FeatureModel(modelData), options);
}
