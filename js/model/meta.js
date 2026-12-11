// Descriptive information about a model as a whole, as plain text.
export const META_FIELDS = [
  { key: 'name', label: 'Name' },
  { key: 'author', label: 'Author' },
  { key: 'description', label: 'Description', multiline: true }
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
