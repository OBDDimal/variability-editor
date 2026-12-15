# variability.dev: Editor

Browser-based viewer and editor for feature models. Opens FeatureIDE XML, shows the tree with its cross-tree constraints, and exports SVG, PNG and PDF. Projects and settings are kept in the browser, the editor works offline, and a project can be downloaded as a ZIP.

## Development

The model counter is the git submodule `vendor/spur`, which `dev`, `build` and `test` compile to WebAssembly. That needs [Emscripten](https://emscripten.org/), CMake, Make, M4 and curl. The first run also downloads GMP and the Python packages of the analyses.

```
git submodule update --init
npm install
npm run dev       # dev server
npm test          # tests of the DOM-free layers
npm run build     # static site in dist/
```

Pushes to `main` are deployed to GitHub Pages by `.github/workflows/pages.yml`.
