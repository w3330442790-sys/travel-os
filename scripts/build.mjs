import { build } from 'esbuild';

const result = await build({
  entryPoints: ['src/main.ts'],
  outfile: 'main.js',
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'cjs',
  external: ['obsidian'],
  minify: true,
  sourcemap: false,
  legalComments: 'eof',
  metafile: true,
  logLevel: 'info'
});
for (const output of Object.values(result.metafile.outputs)) {
  for (const item of output.imports) {
    if (item.external && item.path !== 'obsidian') throw new Error('Unsupported runtime import: ' + item.path);
  }
}
