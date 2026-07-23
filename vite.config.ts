import { crx } from '@crxjs/vite-plugin';
import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from './manifest.config';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  plugins: [crx({ manifest })],
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        popup: resolve(projectRoot, 'src/popup/index.html'),
        offscreen: resolve(projectRoot, 'src/offscreen/index.html')
      }
    }
  }
});
