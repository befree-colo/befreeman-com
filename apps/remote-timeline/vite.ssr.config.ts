import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Same rule as vite.config.ts: bf-* tags are the shared Lit elements, left to the browser.
const isCustomElement = (tag: string) => tag.startsWith('bf-');

const outDir = fileURLToPath(new URL('../../dist/apps/remote-timeline', import.meta.url));

/** After the bundle is written, emit the compiled stylesheet the fragments link to. */
function writeStyles(): Plugin {
  return {
    name: 'bf-ssr-styles',
    apply: 'build',
    async closeBundle() {
      const mod = (await import(`${pathToFileURL(`${outDir}/ssr/render.mjs`).href}?t=${Date.now()}`)) as {
        css: string;
      };
      await writeFile(`${outDir}/styles.css`, mod.css);
    },
  };
}

/** Server-render build: run after the client build (it must not empty the shared outDir). */
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [vue({ template: { compilerOptions: { isCustomElement } } }), tailwindcss(), writeStyles()],
  // Bundle every dependency so the release tool can import the file with no node_modules.
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: 'src/ssr.ts',
    outDir,
    emptyOutDir: false,
    target: 'node20',
    minify: false,
    copyPublicDir: false,
    rollupOptions: { output: { format: 'es', entryFileNames: 'ssr/render.mjs', codeSplitting: false } },
  },
});
