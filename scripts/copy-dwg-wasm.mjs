import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'node_modules', '@mlightcad', 'libredwg-web', 'wasm');
const outDir = join(root, 'public', 'wasm');

if (!existsSync(srcDir)) {
  console.warn('[copy-dwg-wasm] @mlightcad/libredwg-web/wasm not found, skipping copy.');
  process.exit(0);
}

mkdirSync(outDir, { recursive: true });
for (const entry of readdirSync(srcDir)) {
  if (entry.endsWith('.wasm') || entry.endsWith('.js')) {
    cpSync(join(srcDir, entry), join(outDir, entry));
  }
}
console.log(`[copy-dwg-wasm] Copied WASM runtime assets to public/wasm/`);
