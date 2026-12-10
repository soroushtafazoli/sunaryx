import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { demoNotices } from './demoNotices.ts';

// The API runs on :5020 in development (CORS allows http://localhost:5173), so the client calls it directly.
const offlineDemo: Plugin = {
  name: 'offline-demo',
  apply: (_config, { command, mode }) => command === 'build' && mode === 'demo',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => ({
      html: html.replace('<html lang="fa" dir="rtl"', '<html lang="en" dir="ltr"'),
      tags: [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content:
              "default-src 'self'; connect-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'",
          },
          injectTo: 'head-prepend',
        },
      ],
    }),
  },
};

export default defineConfig(({ mode }) => ({
  // Public builds cannot read client env variables, including a private VITE_API_URL.
  envPrefix: mode === 'demo' ? [] : 'VITE_',
  plugins: [react(), offlineDemo, demoNotices],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
}));
