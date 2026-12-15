import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Relative asset paths, so the build works under any path (github.io/<repo>/ or a custom domain)
  base: './',
  plugins: [VitePWA({
    strategies: 'injectManifest', // our own worker; the build only fills in the file list
    srcDir: 'js/sw',
    filename: 'sw.js',
    registerType: 'prompt',
    injectRegister: false, // done in js/pwa.js
    manifest: false, // not an installable app (yet)
    injectManifest: { globPatterns: ['**/*.{js,css,html,svg,woff2}'] }
  })]
});
