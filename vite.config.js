import { defineConfig } from 'vite';

// Relative asset paths, so the build works under any path (github.io/<repo>/ or a custom domain)
export default defineConfig({ base: './' });
