// The example projects that come with FeatureIDE: their feature models, listed from the
// repository's tree and fetched when they are opened.
const EXAMPLES = 'plugins/de.ovgu.featureide.examples/featureide_examples';
const RAW = `https://raw.githubusercontent.com/FeatureIDE/FeatureIDE/develop/${EXAMPLES}/`;
export const TREE_URL = `https://api.github.com/repos/FeatureIDE/FeatureIDE/git/trees/develop:${EXAMPLES}?recursive=1`;

// A project's model, or one of a model's history versions; not what is in hidden folders,
// nor the submodels that only make sense as parts of another
const MODEL = /^(?!(?:.*\/)?\.)(?:(.*)\/model\.(xml|uvl)|(.*)\/history\/([^/]+)\.(xml))$/;
const COLLECTIONS = ['FeatureModels', 'Book']; // folders that hold many examples

// The entries of the repository's tree (the JSON of GitHub's API), one per model:
// { name, version, collection, format, bytes, url, openable }
export function parseExamples(text) {
  return JSON.parse(text).tree.flatMap(({ path, type, size }) => {
    const match = type === 'blob' && path.match(MODEL);
    if (!match) return [];
    const folder = match[1] ?? match[3];
    const extension = match[2] ?? match[5];
    const [first, ...rest] = folder.split('/');
    const collection = rest.length && COLLECTIONS.includes(first) ? first : '';
    return [{
      name: collection ? rest.join('/') : folder,
      version: match[4] ?? '',
      collection: collection || 'Projects',
      format: extension === 'xml' ? 'FeatureIDE' : 'UVL',
      bytes: size,
      url: RAW + path.split('/').map(encodeURIComponent).join('/'),
      openable: extension === 'xml'
    }];
  });
}
