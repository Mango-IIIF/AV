import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { relative, resolve } from 'node:path';
import { defineConfig, type Options } from 'tsup';

const require = createRequire(import.meta.url);

const inlineCssPlugin: NonNullable<Options['esbuildPlugins']>[number] = {
  // `?inline` gives a stylesheet as text, as Vite does, for use inside shadow roots.
  name: 'inline-css',
  setup(build) {
    build.onResolve({ filter: /\.css\?inline$/ }, (args) => ({
      path: `${relative(process.cwd(), require.resolve(args.path.replace(/\?inline$/, ''), { paths: [args.resolveDir] }))}?inline`,
      namespace: 'inline-css',
    }));
    build.onLoad({ filter: /.*/, namespace: 'inline-css' }, async (args) => ({
      contents: await readFile(resolve(args.path.replace(/\?inline$/, '')), 'utf8'),
      loader: 'text',
    }));
  },
};

export default defineConfig({
  // Ready-to-load browser bundle for pages without a bundler (e.g. Drupal, Laravel, plain HTML).
  // React, ReactDOM and Samvera RAMP are bundled into a lazy chunk loaded only when a player mounts.
  entry: { 'mango-av': 'src/index.ts' },
  outDir: 'dist/standalone',
  format: ['esm'],
  splitting: true,
  minify: true,
  sourcemap: false,
  dts: false,
  clean: true,
  target: 'es2022',
  platform: 'browser',
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  noExternal: [/.*/],
  esbuildPlugins: [inlineCssPlugin],
});
