# variability.dev: Editor

Browser-based viewer and editor for feature models. Opens FeatureIDE XML, shows the tree with its cross-tree constraints, and exports SVG, PNG and PDF.

## Development

```
npm install
npm run dev       # dev server
npm test          # tests of the DOM-free layers
npm run build     # static site in dist/
```

Pushes to `main` are deployed to GitHub Pages by `.github/workflows/pages.yml`.
