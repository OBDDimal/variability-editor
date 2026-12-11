import { ROOT_PATH, childPath } from '../model/paths.js';

// The part of the model that is currently visible, as a plain tree:
//   { path, model, indicator, collapsed, children }
// `model` is the feature (null for indicators), `collapsed` marks a feature whose
// subtree is folded away, and `indicator` ({ type, groupIdx, count }) stands in for
// a run of hidden siblings ('left', 'right' or 'diamond' when between visible ones),
// or ('gap', count, firstPath, names) for elided levels between a node and its only
// visible descendant, which is then the gap's single child.
export function buildViewTree(modelRoot, viewState) {
  // A child, preceded by a gap node if it starts a chain of elided levels
  const buildChild = (child, childPathValue) => {
    const names = [];
    let node = child;
    let path = childPathValue;
    for (let next; viewState.isElided(path) && (next = soleVisibleChild(node, path, viewState)); ) {
      names.push(node.name);
      path = childPath(path, next.name);
      node = next;
    }
    const built = build(node, path);
    if (!names.length) return built;
    return {
      path: childPath(childPathValue, '#gap'),
      model: null,
      indicator: { type: 'gap', count: names.length, firstPath: childPathValue, names },
      collapsed: false,
      children: [built]
    };
  };

  const build = (node, path) => {
    const viewNode = { path, model: node, indicator: null, collapsed: false, children: [] };
    if (!node.children?.length) return viewNode;
    if (viewState.isCollapsed(path)) {
      viewNode.collapsed = true;
      return viewNode;
    }
    const groups = viewState.hiddenGroups(path);
    const lastIdx = node.children.length - 1;
    let i = 0;
    while (i < node.children.length) {
      const groupIdx = groups.findIndex(g => g[0] === i);
      if (groupIdx >= 0) {
        const group = groups[groupIdx];
        const end = group[group.length - 1];
        const type = group[0] === 0 ? 'left' : end === lastIdx ? 'right' : 'diamond';
        viewNode.children.push({
          path: childPath(path, `#hidden${groupIdx}`),
          model: null,
          indicator: { type, groupIdx, count: group.length },
          collapsed: false,
          children: []
        });
        i = end + 1;
      } else {
        viewNode.children.push(buildChild(node.children[i], childPath(path, node.children[i].name)));
        i++;
      }
    }
    return viewNode;
  };
  return build(modelRoot, ROOT_PATH);
}

// The one child of an inner node that is neither hidden nor behind a collapse, if there is exactly one
function soleVisibleChild(node, path, viewState) {
  if (viewState.isCollapsed(path) || !node.children?.length) return null;
  const hidden = new Set(viewState.hiddenGroups(path).flat());
  const visible = node.children.filter((_, i) => !hidden.has(i));
  return visible.length === 1 ? visible[0] : null;
}

export function walkViewTree(viewNode, visit) {
  visit(viewNode);
  viewNode.children.forEach(child => walkViewTree(child, visit));
}
