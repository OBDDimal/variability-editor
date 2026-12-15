import { ROOT_PATH, PATH_SEP, childPath, getNodeByPath } from '../model/paths.js';

// What the user has folded away: collapsed subtrees, hidden sibling runs and elided
// levels (an inner node whose only visible child is shown directly below its parent,
// the levels in between being drawn as vertical dots).
// Keyed by node path, independent of the model and of rendering, so it can
// be saved, restored or synced as plain data.
export class ViewState {
  constructor() {
    this.reset();
  }

  // As plain data, and back
  toData() {
    const { collapsed, hidden, elided } = this.clone();
    return { collapsed: [...collapsed], hidden: [...hidden], elided: [...elided] };
  }

  static fromData({ collapsed = [], hidden = [], elided = [] }) {
    const view = new ViewState();
    view.collapsed = new Set(collapsed);
    view.hidden = new Map(hidden.map(([key, groups]) => [key, groups.map(g => [...g])]));
    view.elided = new Set(elided);
    return view;
  }

  reset() {
    this.collapsed = new Set();
    this.hidden = new Map(); // parent path -> groups; a group is a sorted run of child indices
    this.elided = new Set();
  }

  clone() {
    const copy = new ViewState();
    copy.collapsed = new Set(this.collapsed);
    copy.hidden = new Map([...this.hidden].map(([key, groups]) => [key, groups.map(g => [...g])]));
    copy.elided = new Set(this.elided);
    return copy;
  }

  isElided(path) {
    return this.elided.has(path);
  }

  isCollapsed(path) {
    return this.collapsed.has(path);
  }

  toggleCollapsed(path) {
    if (!this.collapsed.delete(path)) this.collapsed.add(path);
  }

  // Collapses every inner node deeper than `maxLevel` (the root is level 0)
  collapseDeeperThan(root, maxLevel) {
    const walk = (node, path, depth) => {
      if (!node.children?.length) return;
      if (depth > maxLevel) this.collapsed.add(path);
      node.children.forEach(child => walk(child, childPath(path, child.name), depth + 1));
    };
    walk(root, ROOT_PATH, 0);
  }

  hiddenGroups(parentPath) {
    return this.hidden.get(parentPath) ?? [];
  }

  // Hides `indices` among the children of `parentPath`. Adjacent or overlapping
  // groups are merged, so every group is one contiguous run with one indicator.
  // Hiding the last of the `childCount` children collapses the parent instead.
  hideSiblings(parentPath, indices, childCount) {
    const merged = new Set(indices);
    const rest = [];
    this.hiddenGroups(parentPath).forEach(group => {
      if (group.some(i => indices.some(j => Math.abs(i - j) <= 1))) group.forEach(i => merged.add(i));
      else rest.push(group);
    });
    rest.push([...merged].sort((a, b) => a - b));
    if (rest.flat().length === childCount) {
      this.hidden.delete(parentPath);
      this.collapsed.add(parentPath);
      return;
    }
    this.hidden.set(parentPath, rest.sort((a, b) => a[0] - b[0]));
  }

  // Folds the whole subtree of each of the children `indices` of `parentPath`, so that a
  // hidden feature does not come back opened when its parent shows all children again
  foldChildren(root, parentPath, indices) {
    const fold = (node, path) => {
      this.hidden.delete(path);
      this.elided.delete(path);
      if (!node.children?.length) return;
      this.collapsed.add(path);
      node.children.forEach(child => fold(child, childPath(path, child.name)));
    };
    const { children } = getNodeByPath(root, parentPath);
    for (const i of indices) fold(children[i], childPath(parentPath, children[i].name));
  }

  unhideGroup(parentPath, groupIdx) {
    this.storeGroups(parentPath, this.hiddenGroups(parentPath).filter((_, i) => i !== groupIdx));
  }

  storeGroups(parentPath, groups) {
    if (groups.length) this.hidden.set(parentPath, groups);
    else this.hidden.delete(parentPath);
  }

  // Hides exactly `indices` among the children of `parentPath` (replacing earlier hiding)
  setHidden(parentPath, indices) {
    const groups = [];
    for (const i of [...indices].sort((a, b) => a - b)) {
      const last = groups[groups.length - 1];
      if (last && last[last.length - 1] === i - 1) last.push(i);
      else groups.push([i]);
    }
    this.storeGroups(parentPath, groups);
  }

  // Whether the node at `path` is drawn as a node of its own: it is not elided,
  // no ancestor is collapsed and it is not among hidden siblings.
  isShown(root, path) {
    if (this.isElided(path)) return false;
    let node = root;
    let nodePath = ROOT_PATH;
    for (const name of path.split(PATH_SEP).slice(1)) {
      if (this.isCollapsed(nodePath)) return false;
      const idx = node.children.findIndex(child => child.name === name);
      if (this.hiddenGroups(nodePath).some(group => group.includes(idx))) return false;
      node = node.children[idx];
      nodePath = childPath(nodePath, name);
    }
    return true;
  }

  // Makes the node at `path` drawn as a node of its own, unfolding everything above it:
  // collapsed ancestors are expanded, elided levels restored, hidden siblings shown.
  unfoldTo(root, path) {
    let node = root;
    let nodePath = ROOT_PATH;
    for (const name of path.split(PATH_SEP).slice(1)) {
      this.collapsed.delete(nodePath);
      this.elided.delete(nodePath);
      const idx = node.children.findIndex(child => child.name === name);
      const groupIdx = this.hiddenGroups(nodePath).findIndex(group => group.includes(idx));
      if (groupIdx >= 0) this.unhideGroup(nodePath, groupIdx);
      node = node.children[idx];
      nodePath = childPath(nodePath, name);
    }
    this.elided.delete(nodePath);
  }

  // Makes the children of the node at `path` visible: it is expanded and none of its
  // children is hidden or elided
  unfoldAround(root, path) {
    this.collapsed.delete(path);
    this.hidden.delete(path);
    getNodeByPath(root, path).children?.forEach(child => this.elided.delete(childPath(path, child.name)));
  }

  // What `unfoldAround` is about to change at `path`, for `restoreAround`
  snapshotAround(root, path) {
    return {
      collapsed: this.collapsed.has(path),
      hidden: this.hiddenGroups(path).map(group => [...group]),
      elided: (getNodeByPath(root, path).children ?? []).map(child => childPath(path, child.name)).filter(p => this.elided.has(p))
    };
  }

  restoreAround(path, { collapsed, hidden, elided }) {
    if (collapsed) this.collapsed.add(path);
    else this.collapsed.delete(path);
    this.storeGroups(path, hidden);
    elided.forEach(p => this.elided.add(p));
  }

  // Edits a snapshot (see snapshotAround) of the node at `path` so that restoring it keeps
  // the child `childName` visible: the node stays expanded and that child is neither
  // hidden nor elided; its siblings are hidden or shown as the snapshot had them.
  keepChildVisible(root, path, snapshot, childName) {
    const { children } = getNodeByPath(root, path);
    const idx = children.findIndex(child => child.name === childName);
    // A collapsed node that is expanded now shows all its children: the others stay hidden
    const hidden = new Set(snapshot.hidden.flat());
    if (snapshot.collapsed) children.forEach((_, i) => hidden.add(i));
    hidden.delete(idx);
    snapshot.collapsed = false;
    snapshot.hidden = [];
    for (const i of [...hidden].sort((x, y) => x - y)) {
      const last = snapshot.hidden[snapshot.hidden.length - 1];
      if (last && last[last.length - 1] === i - 1) last.push(i);
      else snapshot.hidden.push([i]);
    }
    snapshot.elided = snapshot.elided.filter(p => p !== childPath(path, childName));
  }

  // Folds away the levels between the root and the node at `path`: they are elided (dots),
  // which hides their other children. The root's other children stay as they are.
  collapseAbove(root, path) {
    const { ancestors } = planAncestors(root, [path]);
    for (const [ancestor, { kids, others }] of ancestors) {
      this.collapsed.delete(ancestor);
      if (ancestor === ROOT_PATH) {
        for (const idx of kids) {
          const groupIdx = this.hiddenGroups(ancestor).findIndex(group => group.includes(idx));
          if (groupIdx >= 0) this.unhideGroup(ancestor, groupIdx);
        }
      } else {
        this.elided.add(ancestor);
        this.setHidden(ancestor, others);
        this.foldChildren(root, ancestor, others);
      }
    }
    this.elided.delete(path);
  }

  // Makes all the given features visible while unfolding as little as possible.
  // Ancestors that are not shown yet and only lead to one feature are elided (dots)
  // instead of being expanded; everything already visible stays as it is.
  revealMinimal(root, targetPaths) {
    const { targets, ancestors } = planAncestors(root, targetPaths);
    const wasShown = new Map([...ancestors.keys()].map(path => [path, this.isShown(root, path)]));
    for (const [path, { kids, others, leadsToTarget }] of ancestors) {
      const elide = kids.size === 1 && path !== ROOT_PATH && !wasShown.get(path) && !targets.has(path) && !leadsToTarget;
      this.collapsed.delete(path);
      if (elide) {
        this.elided.add(path);
        this.setHidden(path, others);
      } else {
        this.elided.delete(path);
        for (const idx of kids) {
          const groupIdx = this.hiddenGroups(path).findIndex(group => group.includes(idx));
          if (groupIdx >= 0) this.unhideGroup(path, groupIdx);
        }
      }
    }
  }

  // Replaces the state by the smallest diagram that shows the given features: the
  // root, the features, their parents and the places where paths branch. Levels in
  // between are elided, other siblings hidden and the features themselves collapsed.
  focusOn(root, targetPaths) {
    this.reset();
    const { targets, ancestors } = planAncestors(root, targetPaths);
    for (const [path, { kids, others, leadsToTarget }] of ancestors) {
      if (path !== ROOT_PATH && !targets.has(path) && !leadsToTarget && kids.size === 1) this.elided.add(path);
      this.setHidden(path, others);
      this.foldChildren(root, path, others);
    }
    for (const path of targets) {
      if (!ancestors.has(path) && getNodeByPath(root, path)?.children?.length) this.collapsed.add(path);
    }
  }

  // Moves the state of `oldPath` and its descendants to `newPath` (after a rename)
  rekey(oldPath, newPath) {
    const moved = key => (key === oldPath || key.startsWith(oldPath + PATH_SEP) ? newPath + key.slice(oldPath.length) : key);
    this.collapsed = new Set([...this.collapsed].map(moved));
    this.hidden = new Map([...this.hidden].map(([key, groups]) => [moved(key), groups]));
    this.elided = new Set([...this.elided].map(moved));
  }
}

// The ancestors of the target nodes, as Map(path -> { kids, others, leadsToTarget }):
// the indices of the children that lead to a target, the indices of the other
// children, and whether one of the leading children is a target itself.
function planAncestors(root, targetPaths) {
  const targets = new Set(targetPaths);
  const ancestors = new Map();
  for (const path of targetPaths) {
    let node = root;
    let nodePath = ROOT_PATH;
    for (const name of path.split(PATH_SEP).slice(1)) {
      const idx = node.children.findIndex(child => child.name === name);
      if (!ancestors.has(nodePath)) ancestors.set(nodePath, { node, kids: new Set() });
      ancestors.get(nodePath).kids.add(idx);
      node = node.children[idx];
      nodePath = childPath(nodePath, name);
    }
  }
  for (const [path, entry] of ancestors) {
    const { node, kids } = entry;
    entry.others = node.children.map((_, i) => i).filter(i => !kids.has(i));
    entry.leadsToTarget = [...kids].some(i => targets.has(childPath(path, node.children[i].name)));
  }
  return { targets, ancestors };
}
