import { FORMATS } from './formats.js';
import { modelFileName, factLabelFileName } from './projectArchive.js';
import { isStale } from '../model/revision.js';

export const FILE_GROUPS = ['formats', 'analyses', 'misc'];

const GROUP_OF_KIND = { format: 'formats', analysis: 'analyses' }; // any other kind is misc

// A project's files as the sidebar lists them: [{ id, entries }] for every group of
// FILE_GROUPS. An entry is a stored file { name, file, stale } or one that is written on
// demand: the model in every format { name, format: id }, which the formats group starts
// with, and the fact label { name, factLabel: true }, first among the analyses.
//   files: the stored ones (ProjectStore.files); revision: of the current model
export function fileGroups({ name, files, revision }) {
  const groups = Object.fromEntries(FILE_GROUPS.map(id => [id, []]));
  groups.formats.push(...FORMATS.map(format => ({ name: modelFileName(name, format), format: format.id })));
  groups.analyses.push({ name: factLabelFileName(name), factLabel: true });
  // The stored copy of the fact label stands behind the entry above
  const listed = files.filter(file => file.path !== factLabelFileName(name));
  for (const file of listed.sort((a, b) => a.path.localeCompare(b.path))) {
    groups[GROUP_OF_KIND[file.kind] ?? 'misc'].push({ name: file.path, file, stale: isStale(file, revision) });
  }
  return FILE_GROUPS.map(id => ({ id, entries: groups[id] }));
}
