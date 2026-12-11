import { ROOT_PATH, childPath, parentOf, getNodeByPath } from './paths.js';
import { renameInConstraint } from './constraints.js';

// The feature model: a tree of plain objects ({ name, type, abstract, attr, children })
// and a list of constraint strings. It knows nothing about rendering or the DOM,
// so it can run anywhere (main thread, worker) and serialize with toJSON().
//
// Every mutation goes through a method here and emits events:
//   'rename'  { path, newPath, oldName, newName }
//   'type'    { path, type }
//   'change'  after any mutation (what a view re-renders on)
export class FeatureModel {
  #listeners = new Map();

  constructor({ features, constraints = [] }) {
    this.root = features;
    this.constraints = constraints;
  }

  on(type, listener) {
    if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
    this.#listeners.get(type).add(listener);
    return () => this.#listeners.get(type).delete(listener);
  }

  #emit(type, detail) {
    this.#listeners.get(type)?.forEach(listener => listener(detail));
  }

  #changed(type, detail) {
    this.#emit(type, detail);
    this.#emit('change', { kind: type, ...detail });
  }

  get(path) {
    return getNodeByPath(this.root, path);
  }

  parent(path) {
    const parentPath = parentOf(path);
    return parentPath === null ? null : this.get(parentPath);
  }

  contains(name, node = this.root) {
    return node.name === name || (node.children ?? []).some(child => this.contains(name, child));
  }

  // Map of feature name -> path for the given names (one pass over the tree)
  pathsOf(names) {
    const wanted = new Set(names);
    const found = new Map();
    const walk = (node, path) => {
      if (wanted.has(node.name)) found.set(node.name, path);
      node.children?.forEach(child => walk(child, childPath(path, child.name)));
    };
    walk(this.root, ROOT_PATH);
    return found;
  }

  // Returns an error message, or null when `name` is a legal new name for the node.
  // Names are unique model-wide because constraints refer to features by name.
  validateName(path, rawName) {
    const name = rawName.trim();
    if (!name) return 'The name must not be empty.';
    if (/['\u0000-\u001f]/.test(name)) return "The name must not contain quotes (') or control characters.";
    if (name !== this.get(path).name && this.contains(name)) return `A feature named "${name}" already exists.`;
    return null;
  }

  rename(path, rawName) {
    const error = this.validateName(path, rawName);
    if (error) throw new Error(error);
    const node = this.get(path);
    const oldName = node.name;
    const newName = rawName.trim();
    if (newName === oldName) return;
    const parentPath = parentOf(path);
    const newPath = parentPath === null ? ROOT_PATH : childPath(parentPath, newName);
    node.name = newName;
    this.constraints = this.constraints.map(c => renameInConstraint(c, oldName, newName));
    this.#changed('rename', { path, newPath, oldName, newName });
  }

  // or/xor apply to the whole sibling group. mandatory/optional only exist
  // below an and-group, so a group is dissolved into optional features first.
  canChangeType(path, type) {
    const parent = this.parent(path);
    if (!parent) return false;
    return (type !== 'or' && type !== 'xor') || parent.children.length >= 2;
  }

  setType(path, type) {
    if (!this.canChangeType(path, type)) throw new Error(`Cannot change the type of "${path}" to ${type}.`);
    const node = this.get(path);
    const siblings = this.parent(path).children;
    if (type === 'or' || type === 'xor') {
      siblings.forEach(child => { child.type = type; });
    } else {
      siblings.forEach(child => {
        if (child.type === 'or' || child.type === 'xor') child.type = 'optional';
      });
      node.type = type;
    }
    this.#changed('type', { path, type });
  }

  toJSON() {
    return { features: this.root, constraints: this.constraints };
  }
}
