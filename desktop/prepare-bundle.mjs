import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(__dirname, 'server-bundle');

fs.mkdirSync(outDir, { recursive: true });

const esbuildPath = path.join(rootDir, 'node_modules', 'esbuild', 'lib', 'main.js');
const { build } = await import(pathToFileURL(esbuildPath).href);

await build({
  entryPoints: [path.join(rootDir, 'server.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: path.join(outDir, 'server.mjs'),
  banner: {
    js: "import { createRequire as __ahCreateRequire } from 'node:module'; const require = __ahCreateRequire(import.meta.url);",
  },
  external: ['vite', '@vitejs/plugin-react', 'tsx', 'esbuild', 'typescript', 'electron'],
  logLevel: 'info',
});

console.log('[AH TRADING Desktop] Bundled server.ts -> desktop/server-bundle/server.mjs');



