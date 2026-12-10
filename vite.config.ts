import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';

/** Where the source code is offered to users (AGPL-3.0 section 13): package.json `repository`, or ADE_SOURCE_URL. */
const SOURCE = process.env.ADE_SOURCE_URL || JSON.parse(readFileSync('package.json', 'utf8')).repository.url;

export default defineConfig({
  define: { __SOURCE__: JSON.stringify(SOURCE) },
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:8787' } },
});
