#!/usr/bin/env node
// Security scanner — run after backend build to ensure no secrets end up in dist/
import { readdir, readFile } from 'fs/promises';
import { join, extname } from 'path';
import { fileURLToPath } from 'url';

const FORBIDDEN = [
  'SUPABASE_SERVICE_KEY',
  'CLOUDINARY_API_SECRET',
  'supabase_service_key',
  'cloudinary_api_secret',
];

const ALLOWED_EXTENSIONS = new Set(['.js', '.json', '.mjs', '.cjs']);

async function* walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walk(full);
    } else if (ALLOWED_EXTENSIONS.has(extname(entry.name))) {
      yield full;
    }
  }
}

async function main() {
  const distDir = fileURLToPath(new URL('../dist', import.meta.url));

  let violations = 0;

  for await (const filePath of walk(distDir)) {
    const content = await readFile(filePath, 'utf8');
    for (const forbidden of FORBIDDEN) {
      if (content.includes(forbidden)) {
        console.error(`SECURITY VIOLATION: "${forbidden}" found in ${filePath}`);
        violations++;
      }
    }
    // Also flag any .ts source files that leaked into dist
    if (filePath.endsWith('.ts') && !filePath.endsWith('.d.ts')) {
      console.error(`BUILD ERROR: TypeScript source file in dist: ${filePath}`);
      violations++;
    }
  }

  if (violations > 0) {
    console.error(`\n${violations} security violation(s) found — build aborted.`);
    process.exit(1);
  } else {
    console.log('Security scan passed — no secrets in dist/');
  }
}

main().catch(err => {
  console.error('Scanner error:', err);
  process.exit(1);
});
