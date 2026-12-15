import { themeOptions } from './theme.js';
import { t } from '../i18n/i18n.js';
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
    {
      label: editor.isPinned(path) ? t('node.pinned') : t('node.pin'),
      pin: true,
      checked: editor.isPinned(path),
      disabled: editor.isPinned(path) && !node.children?.length, // a leaf that is shown for good has nothing to pin
      action: () => editor.togglePin(path)
    },
    { separator: true },
    { label: t('node.changeTo'), disabled: !parent, submenu: [
      { label: t('node.type.mandatory'), action: () => editor.setType(path, 'mandatory') },
      { label: t('node.type.optional'), action: () => editor.setType(path, 'optional') },
      { label: t('node.type.or'), disabled: !model.canChangeType(path, 'or'), action: () => editor.setType(path, 'or') },
      { label: t('node.type.xor'), disabled: !model.canChangeType(path, 'xor'), action: () => editor.setType(path, 'xor') }
    ] },
    { label: t('node.rename'), action: () => editor.promptRename(viewNode) },
    { label: t('node.hide'), disabled: !parent, action: hide([idx]) },
    { label: t('node.hideMore'), submenu: [
      { label: t('node.hideLeft'), disabled: idx <= 0, action: hide(range(0, idx)) },
      { label: t('node.hideRight'), disabled: idx < 0 || idx >= siblings.length - 1, action: hide(range(idx + 1, siblings.length)) },
      { separator: true },
      { label: t('node.collapseAbove'), disabled: !editor.canCollapseAbove(path), action: () => editor.collapseAbove(path) },
      { label: t('node.collapseBelow'), disabled: !node.children?.length || viewNode.collapsed, action: () => editor.toggleCollapsed(path) }
    ] }
  ];
}

function themeEntries(editor) {
  return [{ label: t('view.theme'), submenu: themeOptions().map(({ id, label }) => ({
    label, checked: editor.theme === id, action: () => editor.setTheme(id)
  })) }];
}

export function exportEntries(editor) {
  return [{ label: t('menu.exportAs'), submenu: ['svg', 'png', 'pdf'].map(format => ({
    label: t('menu.dialogItem', { label: format.toUpperCase() }), action: () => editor.openExportDialog(format)
  })) }];
}

// What can be done with the view; `editor` is null while no model is open
function viewActions(editor) {
  return [
    { label: t('view.showAll'), disabled: !editor, action: () => editor.showAll() },
    { label: t('view.reset'), disabled: !editor, action: () => editor.resetView() },
    { label: t('view.exitFocus'), disabled: !editor?.isFocused, action: () => editor.exitFocus() },
    { label: t('view.clearHighlight'), disabled: !editor?.treeView.hasPinned, action: () => editor.clearHighlight() }
  ];
}

// The entries of the View menu
export function viewEntries(editor) {
  return [
    ...viewActions(editor),
    { separator: true },
    ...(editor ? themeEntries(editor) : [{ label: t('view.theme'), disabled: true }])
  ];
}

// The context menu of the background: the view actions only (theme and export are in the menu bar)
export function canvasMenu(editor) {
  return viewActions(editor);
}

// What can be done with some features, e.g. an atomic set; `copy`: further things to copy
export function featuresMenu(editor, names, copy = []) {
  return [
    { label: t('constraint.show'), action: () => editor.revealFeatures(names) },
    { label: t('constraint.focus'), action: () => editor.focusFeatures(names) },
    { separator: true },
    ...copy,
    { label: t('constraint.copyNames'), action: () => editor.copyText(names.join('\n'), 'toast.copied.names') }
  ];
}

export function constraintMenu(editor, constraint) {
  return featuresMenu(editor, featureNamesIn(constraint), [
    { label: t('constraint.copy'), action: () => editor.copyText(constraintLabel(constraint), 'toast.copied.constraint') }
  ]);
}
