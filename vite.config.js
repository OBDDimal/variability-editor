import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Relative asset paths, so the build works under any path (github.io/<repo>/ or a custom domain)
  base: './',
  worker: { format: 'es' }, // Pyodide imports its runtime at run time
  optimizeDeps: { exclude: ['pyodide'] },
  plugins: [VitePWA({
    strategies: 'injectManifest', // our own worker; the build only fills in the file list
    srcDir: 'js/sw',
    filename: 'sw.js',
    registerType: 'prompt',
    injectRegister: false, // done in js/pwa.js
    manifest: false, // not an installable app (yet)
    // With the Python runtime and packages (public/pyodide/), so analyses work offline
    injectManifest: {
      globPatterns: ['**/*.{js,mjs,css,html,svg,woff2,wasm,zip,whl,json}'],
      maximumFileSizeToCacheInBytes: 15 * 1024 * 1024
    }
  })]
});
