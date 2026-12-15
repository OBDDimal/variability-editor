import { t } from '../i18n/i18n.js';
import { cachedText } from '../io/cachedText.js';
import { INDEX_URL, parseBenchmark } from '../io/benchmark.js';
import { TREE_URL, parseExamples } from '../io/featureIdeExamples.js';
import { formatSize } from './format.js';

// The model collections of the landing page, as modelList takes them; by tab panel id.
// Their titles are translated when the list is built.
export const COLLECTIONS = {
  'fme-panel-benchmark': () => ({
    load: async () => parseBenchmark(await cachedText(INDEX_URL)).map(model => ({
      ...model,
      name: [model.name, model.version].filter(Boolean).join(' '),
      detail: model.origin
    })).map(model => ({ ...model, project: model.name })),
    columns: [
      column('domain', { ascending: true }),
      column('year', { numeric: true, searched: true, content: row => known(row.year, String) }),
      column('features', { numeric: true, content: row => known(row.features, number) }),
      column('constraints', { numeric: true, content: row => known(row.constraints, number) })
    ],
    size: { key: 'features', bounds: [100, 1000, 10000], text: number, last: below => below - 1 }
  }),
  'fme-panel-featureide': () => ({
    load: async () => parseExamples(await cachedText(TREE_URL)).map(model => ({
      ...model,
      detail: model.version,
      project: [model.name, model.version].filter(Boolean).join(' ')
    })),
    columns: [
      column('collection', { ascending: true }),
      column('bytes', { numeric: true, content: row => formatSize(row.bytes) })
    ],
    size: { key: 'bytes', bounds: [10 * 1024, 100 * 1024, 1024 * 1024], text: formatSize, last: below => below }
  })
};

const column = (key, props) => ({ key, title: t(`models.column.${key}`), ...props });
const number = value => value.toLocaleString(document.documentElement.lang);
const known = (value, text) => (value < 0 ? '—' : text(value)); // -1: the table does not have it
