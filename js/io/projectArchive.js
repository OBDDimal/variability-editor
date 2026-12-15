import { FORMATS } from './formats.js';
import { modelRevision, isStale } from '../model/revision.js';
import { ViewState } from '../state/viewState.js';
import { t } from '../i18n/i18n.js';

const MANIFEST = 'project.json';
const VERSION = 1;

// The name of the file the model is written to in a format of FORMATS
export const modelFileName = (name, format) => `${baseSegment(name)}.${format.extension}`;
export const factLabelFileName = name => `${baseSegment(name)}-fact-label.json`;
export const analysesFileName = name => `${baseSegment(name)}-analyses.json`;
const baseSegment = name => safeSegment(name) || 'feature-model';

// Writing and reading the contents of a project archive:
//   project.json        what is in the archive, and which revision each file belongs to
//   model/<name>.<ext>  the model in every format, written from its current state
//   files/…             stored files that match the model
//   stale/…             stored files computed from an earlier state of the model
// Returns { entries: [{ path, data }], warnings } for createZip.
export function projectEntries({ name, model, view, files = [] }) {
  const revision = modelRevision(model);
  const warnings = [];
  const formats = FORMATS.map(format => {
    const result = format.serialize(model);
    warnings.push(...result.warnings);
    return { path: `model/${modelFileName(name, format)}`, format: format.id, data: result.text };
  });
  const stored = files.map(file => {
    const stale = isStale(file, revision);
    const path = file.path.split('/').map(safeSegment).filter(Boolean).join('/');
    return { path: `${stale ? 'stale' : 'files'}/${path}`, kind: file.kind, revision: file.revision, stale, data: file.data };
  });
  const listed = ({ data, ...entry }) => entry;
  const manifest = {
    version: VERSION,
    name,
    revision,
    view,
    model: formats.map(listed),
    files: stored.map(listed),
    warnings
  };
  return {
    entries: [{ path: MANIFEST, data: JSON.stringify(manifest, null, 2) + '\n' }, ...formats, ...stored],
    warnings
  };
}

// The project in the entries of an archive (see readZip):
// { name, model, view, files: [{ path, kind, data: Blob, revision }] }. The model is taken
// from the JSON copy; files keep the revision they were computed from, so stale ones stay stale.
export function readProject(entries) {
  const byPath = new Map(entries.map(entry => [entry.path, entry.data]));
  const required = path => {
    const data = byPath.get(path);
    if (!data) throw new Error(t('error.projectMissing', { path }));
    return data;
  };
  const text = path => new TextDecoder().decode(required(path));
  const json = path => {
    try {
      return JSON.parse(text(path));
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error(t('error.invalidJson', { message: error.message }));
      throw error;
    }
  };

  if (!byPath.has(MANIFEST)) throw new Error(t('error.notProject'));
  const manifest = json(MANIFEST);
  if (manifest?.version !== VERSION) throw new Error(t('error.projectVersion'));
  const modelEntry = manifest.model?.find(entry => entry.format === 'json');
  if (!modelEntry) throw new Error(t('error.notProject'));

  const files = (manifest.files ?? []).map(({ path, kind, revision }) => {
    if (typeof path !== 'string' || !revision) throw new Error(t('error.notProject'));
    const stored = path.split('/').slice(1).map(safeSegment).filter(Boolean).join('/'); // without files/ or stale/
    return { path: stored, kind, revision, data: new Blob([required(path)]) };
  });
  return { name: String(manifest.name || 'feature-model'), model: json(modelEntry.path), view: viewData(manifest.view), files };
}

// The view state if it has the right shape, otherwise none (the default view is used)
function viewData(view) {
  try {
    return view ? ViewState.fromData(view).toData() : undefined;
  } catch {
    return undefined;
  }
}

// A path segment that cannot leave the archive; empty for '.', '..' and ''
function safeSegment(segment) {
  return /^\.{0,2}$/.test(segment) ? '' : segment.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
}
