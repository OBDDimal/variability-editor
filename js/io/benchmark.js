// The feature-model benchmark of Sundermann et al. (SPLC'24): its table of models. The
// models themselves are fetched from the repository when they are opened.
const RAW = 'https://raw.githubusercontent.com/SoftVarE-Group/feature-model-benchmark/master/';
export const INDEX_URL = `${RAW}statistics/Complete.csv`;

// The entries of statistics/Complete.csv (semicolons, no quoting), one per model:
// { name, version, origin, domain, format, year, features, constraints, url, openable }. A number
// the table does not have is -1. `openable`: the editor reads the file, which so far means
// FeatureIDE XML (the column Format tells apart the other XML format, SXFM).
export function parseBenchmark(text) {
  const [head, ...lines] = text.split(/\r?\n/).filter(Boolean).map(line => line.split(';'));
  const number = value => (value === '' || Number.isNaN(Number(value)) ? -1 : Number(value));
  return lines.map(fields => {
    const row = Object.fromEntries(head.map((key, i) => [key, fields[i] ?? '']));
    return {
      name: row.Name,
      version: row.Version,
      origin: row.Origin,
      domain: row.Domain,
      format: row.Path.endsWith('.zip') ? `${row.Format === 'xml' ? 'XML' : row.Format} (ZIP)` : row.Format,
      year: number(row.Year),
      features: number(row.NumberOfFeatures),
      constraints: number(row.Number_Constraints),
      url: RAW + row.Path.split('/').map(encodeURIComponent).join('/'),
      openable: row.Path.endsWith('.xml') && row.Format !== 'SXFM'
    };
  });
}
