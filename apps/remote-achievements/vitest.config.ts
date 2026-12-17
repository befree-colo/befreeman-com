import { defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [tailwindcss()],
  define: {
    __CONTENT_DIR__: JSON.stringify(fileURLToPath(new URL('../../libs/content/content', import.meta.url))),
    __DIST_DIR__: JSON.stringify(
      fileURLToPath(new URL('../../dist/apps/remote-achievements', import.meta.url)),
    ),
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    server: { deps: { external: [/\/ssr\/render\.mjs$/] } },
  },
});
