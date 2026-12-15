// Descriptive information about a model as a whole, as plain text.
export const META_FIELDS = [
  { key: 'name', labelKey: 'meta.name' },
  { key: 'author', labelKey: 'meta.author' },
  { key: 'description', labelKey: 'meta.description', multiline: true }
];

// Only the known fields, as trimmed non-empty strings. Accepts anything (e.g. parsed JSON).
export function cleanMeta(meta) {
  const clean = {};
  for (const { key } of META_FIELDS) {
    const value = typeof meta?.[key] === 'string' ? meta[key].trim() : '';
    if (value) clean[key] = value;
  }
  return clean;
}

// File names that say nothing about the model (FeatureIDE calls every one of them model.xml)
const GENERIC_NAMES = ['model', 'feature-model', 'shared-model'];

// What to call a project made from `data` = { features, meta? }, read from the file `fileName`
export function documentName(fileName, { features, meta }) {
  return meta?.name || (GENERIC_NAMES.includes(fileName.toLowerCase()) ? features.name : fileName);
}
