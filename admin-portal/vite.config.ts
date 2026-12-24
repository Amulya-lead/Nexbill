import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const apiProxy = {
  '/api': {
    target: 'http://127.0.0.1:4310',
    changeOrigin: true,
  },
};

export default defineConfig({
  root: __dirname,
  base: './',
  publicDir: path.resolve(__dirname, '../public'),
  plugins: [react(), tailwindcss()],
  build: {
    outDir: path.resolve(__dirname, '../dist-admin-site'),
    emptyOutDir: true,
  },
  server: {
    host: true,
    port: 5174,
    strictPort: true,
    proxy: apiProxy,
  },
  preview: {
    host: true,
    port: 5174,
    strictPort: true,
    proxy: apiProxy,
  },
});
