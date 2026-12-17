// @ts-check
import { createConfig } from '@nx/angular-rspack';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import tailwindcss from '@tailwindcss/postcss';

const root = fileURLToPath(new URL('.', import.meta.url));
const outDir = fileURLToPath(new URL('../../dist/apps/remote-achievements', import.meta.url));

/**
 * Keep only the bundle (the Angular build also emits an index page and a routes file, which would replace the
 * client build's), then write the compiled stylesheet the fragments link to.
 */
class EmitRenderEntry {
  /** @param {import('@rspack/core').Compiler} compiler */
  apply(compiler) {
    compiler.hooks.emit.tap('bf-ssr-only', (compilation) => {
      for (const name of Object.keys(compilation.assets))
        if (name !== 'ssr/render.mjs') compilation.deleteAsset(name);
    });
    compiler.hooks.afterEmit.tapPromise('bf-ssr-styles', async () => {
      const mod = await import(`${pathToFileURL(`${outDir}/ssr/render.mjs`).href}?t=${Date.now()}`);
      await writeFile(`${outDir}/styles.css`, mod.css);
    });
  }
}

/**
 * Server-render build: run after the client build (it must not clean the shared output directory). It reuses
 * the Angular compiler setup of the client build, so templates are compiled ahead of time and type-checked,
 * then swaps the browser target for one self-contained Node module.
 */
const [config] = await createConfig({
  options: {
    root,
    browser: './src/ssr.ts',
    index: './src/index.html',
    tsConfig: './tsconfig.ssr.json',
    polyfills: [],
    outputPath: { base: '../../dist/apps/remote-achievements', browser: '' },
    outputHashing: 'none',
    deleteOutputPath: false,
    define: { ngDevMode: 'false', ngServerMode: 'true', ngJitMode: 'false' },
    skipTypeChecking: false,
    optimization: false,
    sourceMap: false,
  },
});

const inlineCssRule = {
  resourceQuery: /inline/,
  type: 'asset/source',
  use: [{ loader: 'postcss-loader', options: { postcssOptions: { plugins: [tailwindcss()] } } }],
};
for (const rule of config.module?.rules ?? []) {
  if (
    rule &&
    typeof rule === 'object' &&
    String(rule.test).includes('css') &&
    Array.isArray(rule.oneOf) &&
    !String(rule.test).includes('scss')
  ) {
    rule.oneOf.unshift(inlineCssRule);
  }
}

export default {
  ...config,
  mode: 'production',
  target: 'node20',
  devtool: false,
  entry: { render: './src/ssr.ts' },
  experiments: { ...config.experiments, outputModule: true },
  output: {
    path: outDir,
    filename: 'ssr/render.mjs',
    module: true,
    chunkFormat: 'module',
    library: { type: 'module' },
    clean: false,
  },
  // Bundle every dependency into one file (no externals, no async chunks) so the release tool can import it
  // with no node_modules.
  externals: [],
  externalsPresets: { node: true },
  optimization: { minimize: false, splitChunks: false, runtimeChunk: false },
  resolve: {
    ...config.resolve,
    mainFields: ['es2022', 'es2015', 'module', 'main'],
    conditionNames: ['node', 'import', 'module', 'default'],
  },
  module: {
    ...config.module,
    parser: {
      ...config.module?.parser,
      javascript: { ...config.module?.parser?.javascript, dynamicImportMode: 'eager' },
    },
  },
  plugins: [...(config.plugins ?? []), new EmitRenderEntry()],
};
