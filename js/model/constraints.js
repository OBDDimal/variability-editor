// Constraints are strings with quoted feature names: ('A' & 'B') => !'C'

export function constraintLabel(constraint) {
  return constraint.replace(/'([^']+)'/g, '$1');
}

export function featureNamesIn(constraint) {
  return Array.from(constraint.matchAll(/'([^']+)'/g), m => m[1]);
}

export function renameInConstraint(constraint, oldName, newName) {
  return constraint.split(`'${oldName}'`).join(`'${newName}'`);
}
