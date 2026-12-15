# variability.dev: Editor

Browser-based viewer and editor for feature models. Opens FeatureIDE XML, shows the tree with its cross-tree constraints, and exports SVG, PNG and PDF. Projects and settings are kept in the browser, the editor works offline, and a project can be downloaded as a ZIP.

## Development

```
npm install
npm run dev       # dev server
npm test          # tests of the DOM-free layers
npm run build     # static site in dist/
```

Pushes to `main` are deployed to GitHub Pages by `.github/workflows/pages.yml`.
