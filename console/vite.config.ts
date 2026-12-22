// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  plugins: [react()],
  server: { port: 3100, proxy: { '/api': 'http://127.0.0.1:8200', '/auth': 'http://127.0.0.1:8200' } },
  build: {
    outDir: '../src/cp/static',
    emptyOutDir: true,
    chunkSizeWarningLimit: 500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules\/(react|react-dom|scheduler)\// },
            { name: 'mantine', test: /node_modules\/@mantine\// },
            { name: 'vendor', test: /node_modules\// },
          ],
        },
      },
    },
  },
});
