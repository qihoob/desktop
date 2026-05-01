import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

/**
 * Standalone Vite config for running the renderer in a plain browser
 * during Playwright E2E tests.  This avoids launching the full Electron
 * shell (electron-vite dev) so Playwright can drive a standard Chromium
 * instance against the Vite dev server.
 */
export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  plugins: [react()],
  resolve: {
    alias: {
      '@renderer': resolve(__dirname, 'src/renderer'),
      '@shared': resolve(__dirname, 'src/shared'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 4175,
    strictPort: true,
  },
});
