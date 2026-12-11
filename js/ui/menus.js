import { THEMES } from './theme.js';
import { constraintLabel, featureNamesIn } from '../model/constraints.js';

// Context menu contents. They only read the editor and call its commands.

export function nodeMenu(editor, viewNode) {
  const { path, model: node } = viewNode;
  const { model } = editor;
  const parent = model.parent(path);
  const siblings = parent?.children ?? [];
  const idx = siblings.indexOf(node);
  const range = (from, to) => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
  const hide = indices => () => editor.hideSiblings(path, indices);

  return [
    { label: 'Change to', disabled: !parent, submenu: [
      { label: 'mandatory (feature)', action: () => editor.setType(path, 'mandatory') },
      { label: 'optional (feature)', action: () => editor.setType(path, 'optional') },
      { label: 'or (group)', disabled: !model.canChangeType(path, 'or'), action: () => editor.setType(path, 'or') },
      { label: 'xor (group)', disabled: !model.canChangeType(path, 'xor'), action: () => editor.setType(path, 'xor') }
    ] },
    { label: 'Rename', action: () => editor.promptRename(viewNode) },
    {
      label: editor.view.isCollapsed(path) ? 'Uncollapse below' : 'Collapse below',
      disabled: !node.children?.length,
      action: () => editor.toggleCollapsed(path)
    },
    { label: 'Hide node', disabled: !parent, action: hide([idx]) },
    { label: 'Hide …', disabled: !parent, submenu: [
      { label: 'All siblings to the left', disabled: idx <= 0, action: hide(range(0, idx)) },
      { label: 'All siblings to the right', disabled: idx < 0 || idx >= siblings.length - 1, action: hide(range(idx + 1, siblings.length)) }
    ] }
  ];
}

export function themeEntries(editor) {
  return [{ label: 'Theme', submenu: THEMES.map(({ id, label }) => ({
    label, checked: editor.theme === id, action: () => editor.setTheme(id)
  })) }];
}

export function exportEntries(editor) {
  return [{ label: 'Export as', submenu: ['svg', 'png', 'pdf'].map(format => ({
    label: format.toUpperCase() + '…', action: () => editor.openExportDialog(format)
  })) }];
}

// The entries of the View menu; `editor` is null while no model is open
export function viewEntries(editor) {
  return [
    { label: 'Show all', disabled: !editor, action: () => editor.showAll() },
    { label: 'Reset view', disabled: !editor, action: () => editor.resetView() },
    { label: 'Exit focus', disabled: !editor?.isFocused, action: () => editor.exitFocus() },
    { label: 'Clear highlight', disabled: !editor?.treeView.hasPinned, action: () => editor.clearHighlight() },
    { separator: true },
    ...(editor ? themeEntries(editor) : [{ label: 'Theme', disabled: true }])
  ];
}

export function canvasMenu(editor) {
  return [...viewEntries(editor), { separator: true }, ...exportEntries(editor)];
}

export function constraintMenu(editor, constraint) {
  const names = featureNamesIn(constraint);
  return [
    { label: 'Show features', action: () => editor.revealFeatures(names) },
    { label: 'Focus on features', action: () => editor.focusFeatures(names) },
    { separator: true },
    { label: 'Copy constraint', action: () => editor.copyText(constraintLabel(constraint), 'the constraint') },
    { label: 'Copy feature names', action: () => editor.copyText(names.join('\n'), 'the feature names') }
  ];
}
