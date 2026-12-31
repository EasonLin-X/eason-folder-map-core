import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
const outdir = 'dist/eason-folder-map';
mkdirSync(outdir, { recursive: true });
await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  external: ['obsidian'],
  target: 'es2022',
  outdir,
  charset: 'utf8',
  legalComments: 'inline',
});
for (const file of ['manifest.json', 'styles.css', 'LICENSE', 'README.md'])
  copyFileSync(file, outdir + '/' + file);
