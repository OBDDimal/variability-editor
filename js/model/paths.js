// A node is addressed by its path: the names from the root down, joined by
// PATH_SEP (a control character, so feature names can contain any text).
export const PATH_SEP = '\u001f';
export const ROOT_PATH = 'root';

export function childPath(path, name) {
  return path + PATH_SEP + name;
}

export function parentOf(path) {
  const i = path.lastIndexOf(PATH_SEP);
  return i < 0 ? null : path.slice(0, i);
}

export function getNodeByPath(root, path) {
  let node = root;
  for (const name of path.split(PATH_SEP).slice(1)) {
    node = node.children?.find(child => child.name === name);
    if (!node) return null;
  }
  return node;
}
