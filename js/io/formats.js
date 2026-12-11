import { parseFeatureIDE } from './featureIdeImport.js';
import { serializeFeatureIDE } from './featureIdeExport.js';
import { normalizeGroups } from '../model/normalize.js';
import { cleanMeta } from '../model/meta.js';

// Model file formats. To support another one, add an entry:
//   id, label, extension, mime
//   detect(text) -> boolean   cheap check on the file content, for auto-detection
//   parse(text)  -> { features, constraints?, meta? }, throws an Error with a readable message
//   serialize({ features, constraints, meta? }) -> { text, warnings: [string] }
//   metaNote     what the format can store of the model's meta information, if not all
export const FORMATS = [
  {
    id: 'featureide',
    label: 'FeatureIDE XML',
    extension: 'xml',
    mime: 'application/xml',
    detect: text => text.trimStart().startsWith('<'),
    metaNote: 'FeatureIDE XML can store the description only; name and author are not saved.',
    parse: parseFeatureIDE,
    serialize: serializeFeatureIDE
  },
  {
    id: 'json',
    label: 'JSON',
    extension: 'json',
    mime: 'application/json',
    detect: text => text.trimStart().startsWith('{'),
    parse: text => {
      let data;
      try {
        data = JSON.parse(text);
      } catch (error) {
        throw new Error(`Not valid JSON: ${error.message}`);
      }
      if (!data?.features?.name) throw new Error('The JSON must contain a "features" tree whose root has a "name".');
      return data;
    },
    serialize: data => ({ text: JSON.stringify(data, null, 2) + '\n', warnings: [] })
  }
];

export const AUTO = 'auto';

// Value for a file input's accept attribute
export const FILE_ACCEPT = FORMATS.map(f => `.${f.extension}`).join(',');

function formatById(id) {
  return FORMATS.find(format => format.id === id) ?? null;
}

export function detectFormat(text) {
  return FORMATS.find(format => format.detect(text)) ?? null;
}

// Text -> { features, constraints, format } ready for the editor. `formatId` is a
// format id or AUTO.
export function parseModel(text, formatId = AUTO) {
  const format = formatId === AUTO ? detectFormat(text) : formatById(formatId);
  if (!format) throw new Error('The file format was not recognised. Choose a format explicitly.');
  const { features, constraints = [], meta } = format.parse(text);
  features.type ??= 'mandatory';
  normalizeGroups(features);
  return { features, constraints, meta: cleanMeta(meta), format: format.id };
}
