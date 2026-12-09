// @ts-check
import { defineConfig } from '@rspack/cli';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import tailwindcss from '@tailwindcss/postcss';

const root = fileURLToPath(new URL('.', import.meta.url));
const outDir = fileURLToPath(new URL('../../dist/apps/remote-skills', import.meta.url));

/** After the bundle is written, emit the compiled stylesheet the fragments link to. */
class WriteStyles {
  /** @param {import('@rspack/core').Compiler} compiler */
  apply(compiler) {
    compiler.hooks.afterEmit.tapPromise('bf-ssr-styles', async () => {
      const mod = await import(`${pathToFileURL(`${outDir}/ssr/render.mjs`).href}?t=${Date.now()}`);
      await writeFile(`${outDir}/styles.css`, mod.css);
    });
  }
}

/** Server-render build: run after the client build (it must not clean the shared output directory). */
export default defineConfig({
  context: root,
  mode: 'production',
  target: 'node20',
  devtool: false,
  entry: { render: './src/ssr.tsx' },
  experiments: { outputModule: true },
  output: {
    path: outDir,
    filename: 'ssr/render.mjs',
    module: true,
    chunkFormat: 'module',
    library: { type: 'module' },
    clean: false,
  },
  // Bundle every dependency (no externals) so the release tool can import the file with no node_modules.
  optimization: { minimize: false, splitChunks: false },
  resolve: { extensions: ['.tsx', '.ts', '.js'] },
  module: {
    rules: [
      {
        test: /\.css$/,
        resourceQuery: /inline/,
        type: 'asset/source',
        use: [{ loader: 'postcss-loader', options: { postcssOptions: { plugins: [tailwindcss()] } } }],
      },
      {
        test: /\.tsx?$/,
        loader: 'builtin:swc-loader',
        options: {
          jsc: {
            parser: { syntax: 'typescript', tsx: true },
            transform: { react: { runtime: 'automatic' } },
          },
        },
        type: 'javascript/auto',
      },
    ],
  },
  plugins: [new WriteStyles()],
});
