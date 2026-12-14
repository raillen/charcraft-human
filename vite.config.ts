import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

/**
 * Heavy runtime assets live on the repository's `assets` branch, not on the code
 * branch (Google AI Studio imports only the first 1000 files of a repository).
 * With a local copy in public/assets/ (`npm run assets:fetch`, CI, Pages deploy)
 * the app serves it itself; without one it loads the published copy from
 * GitHub Pages. VITE_ASSET_BASE_URL overrides the choice. See src/engine/assetBase.ts.
 */
const PUBLISHED_ASSET_BASE = 'https://raillen.github.io/charcraft-human/assets/';

function resolveAssetBaseOverride(): string {
  if (process.env.VITE_ASSET_BASE_URL) {
    return process.env.VITE_ASSET_BASE_URL;
  }
  const localAssets = path.resolve(import.meta.dirname, 'public/assets/mpfb2');
  return fs.existsSync(localAssets) ? '' : PUBLISHED_ASSET_BASE;
}

export default defineConfig(() => {
  const assetBase = resolveAssetBaseOverride();
  if (assetBase) {
    console.info(`[polyforge] public/assets/ ausente: assets carregados de ${assetBase}`);
  }
  return {
    define: {
      __POLYFORGE_ASSET_BASE__: JSON.stringify(assetBase),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
