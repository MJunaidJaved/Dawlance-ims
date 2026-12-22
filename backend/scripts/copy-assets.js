#!/usr/bin/env node
// Copy non-TypeScript assets (SQL files) from src/ to dist/
import { cpSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { join } from 'path';

const root = fileURLToPath(new URL('..', import.meta.url));

// Copy SQL migration files
const srcMigrations = join(root, 'src', 'db', 'migrations');
const dstMigrations = join(root, 'dist', 'src', 'db', 'migrations');

mkdirSync(dstMigrations, { recursive: true });
cpSync(srcMigrations, dstMigrations, {
  recursive: true,
  filter: (src) => src.endsWith('.sql') || !src.includes('.'),
});

// Copy catalog JSON (seed data)
const srcData = join(root, 'src', 'data');
const dstData = join(root, 'dist', 'src', 'data');

mkdirSync(dstData, { recursive: true });
cpSync(srcData, dstData, {
  recursive: true,
  filter: (src) => src.endsWith('.json') || !src.includes('.'),
});

console.log('Assets copied: migrations SQL files, catalog JSON');
