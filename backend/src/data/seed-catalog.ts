/**
 * Seeds the Dawlance catalog (catalog_products / catalog_images / categories)
 * from catalog.clean.json, and optionally creates an inventory `products` row
 * for each catalog model.
 *
 * Exported for server.ts first run. Also runnable directly:
 *   node --import=tsx src/data/seed-catalog.ts [--db path/to/app.db] [--dry-run] [--no-activate]
 *
 * Idempotent and deterministic: ids are derived from slugs, so every device
 * (and the cloud) ends up with identical catalog rows.
 */

import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { v5 as uuidv5 } from 'uuid';
import { PLACEHOLDER_PRICE_PAISA } from './default-price.js';
import { openDatabase, type Db } from '../db/connection.js';
import { runMigrations } from '../db/migrate.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Fixed namespace: never change it, or every derived id changes.
const NS = '6f1c2a54-3b7e-4d0a-9c1e-8d2b5f7a1e90';

// DEV: create an inventory product for every catalog model so the POS has data.
// Set to false before go-live: shops then add only the models they stock.
const ACTIVATE_DEFAULT = true;

// Small items sold without serial numbers.
const NON_SERIALIZED = new Set([
  'Blender', 'Electric Kettle', 'Toaster', 'Sandwich Maker', 'Hair Dryer',
  'Hair Straightener', 'Dry Iron', 'Steam Iron', 'Air Fryer', 'Vacuum Cleaner',
]);

interface CleanProduct {
  slug: string;
  name: string;
  modelCode: string | null;
  family: string;
  parentCategory: string | null;
  primaryCategory: { slug: string | null; name: string | null };
  listPricePaisa: number | null;
  originalPricePaisa: number | null;
  colour: string | null;
  attrs: Record<string, unknown>;
  specs: { section: string; items: { label: string; value: string }[] }[];
  warranty: Record<string, string> | null;
  images: {
    thumbnail: string | null;
    gallery: string[];
    localThumbnail: string | null;
    localGallery: string[];
  };
  sourceUrl: string | null;
}

interface CleanCatalog {
  generatedAt: string;
  count: number;
  attributeDefs: unknown[];
  products: CleanProduct[];
}

export interface SeedResult {
  categoriesCreated: number;
  productsCreated: number;
  productsSkipped: number;
  catalogUpserted: number;
}

class DryRunRollback extends Error {}

function resolveCatalogPath(): string {
  const candidates = [
    join(__dirname, 'catalog.clean.json'),
    join(process.cwd(), 'src', 'data', 'catalog.clean.json'),
    join(process.cwd(), 'dist', 'src', 'data', 'catalog.clean.json'),
    join(process.cwd(), 'backend', 'src', 'data', 'catalog.clean.json'),
    join(process.cwd(), 'data', 'catalog', 'catalog.clean.json'),
  ];
  for (const p of candidates) if (existsSync(p)) return p;
  throw new Error(`catalog.clean.json not found. Looked in:\n  ${candidates.join('\n  ')}`);
}

export function seedCatalog(db: Db, dryRun = false, activate = ACTIVATE_DEFAULT): SeedResult {
  const catalog = JSON.parse(
    readFileSync(resolveCatalogPath(), 'utf-8').replace(/^\uFEFF/, ''),
  ) as CleanCatalog;

  const now = new Date().toISOString();
  const res: SeedResult = { categoriesCreated: 0, productsCreated: 0, productsSkipped: 0, catalogUpserted: 0 };

  // ── categories (reuse an existing one with the same name; names are UNIQUE) ──
  const catByName = db.prepare('SELECT id, deleted_at FROM categories WHERE name = ?');
  const insCat = db.prepare(
    'INSERT INTO categories (id, name, parent_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
  );
  const reviveCat = db.prepare('UPDATE categories SET deleted_at = NULL, updated_at = ? WHERE id = ?');
  const catCache = new Map<string, string>();
  const ensureCategory = (name: string, parentId: string | null, derivedId: string): string => {
    const key = `${parentId ?? ''}|${name}`;
    const hit = catCache.get(key);
    if (hit) return hit;
    const row = catByName.get(name) as { id: string; deleted_at: string | null } | undefined;
    let id: string;
    if (row) {
      id = row.id;
      if (row.deleted_at) reviveCat.run(now, id);
    } else {
      id = derivedId;
      insCat.run(id, name, parentId, now, now);
      res.categoriesCreated++;
    }
    catCache.set(key, id);
    return id;
  };

  // ── catalog ──
  const metaGet = db.prepare('SELECT value FROM catalog_meta WHERE key = ?');
  const metaSet = db.prepare(
    'INSERT INTO catalog_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  const upsertCatalog = db.prepare(
    `INSERT INTO catalog_products
       (id, name, model_code, brand, family, category_id, colour, list_price, original_price,
        attrs, specs, warranty, thumbnail_url, thumbnail_local, source_url, created_at, updated_at)
     VALUES (?, ?, ?, 'Dawlance', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name, model_code = excluded.model_code, family = excluded.family,
       category_id = excluded.category_id, colour = excluded.colour,
       list_price = excluded.list_price, original_price = excluded.original_price,
       attrs = excluded.attrs, specs = excluded.specs, warranty = excluded.warranty,
       thumbnail_url = excluded.thumbnail_url, thumbnail_local = excluded.thumbnail_local,
       source_url = excluded.source_url, updated_at = excluded.updated_at`,
  );
  const delImages = db.prepare('DELETE FROM catalog_images WHERE catalog_product_id = ?');
  const insImage = db.prepare(
    `INSERT INTO catalog_images (id, catalog_product_id, kind, position, cloud_url, local_path)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );

  // ── inventory products ──
  const findByCatalog = db.prepare('SELECT id FROM products WHERE catalog_product_id = ?');
  const modelTaken = db.prepare('SELECT 1 FROM products WHERE model_code = ?');
  const insProduct = db.prepare(
    `INSERT INTO products (id, category_id, brand, model_code, name, is_serialized,
       cost_price, cash_price, min_cash_price, reorder_level, is_active, image_filename,
       product_type, inverter_type, original_price, warranty, specs, url,
       catalog_product_id, created_at, updated_at)
     VALUES (?, ?, 'Dawlance', ?, ?, ?, ?, ?, NULL, 0, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  // model codes shared by several catalog entries (colour variants)
  const modelCount = new Map<string, number>();
  for (const p of catalog.products) {
    if (p.modelCode) modelCount.set(p.modelCode, (modelCount.get(p.modelCode) ?? 0) + 1);
  }

  const sameVersion =
    (metaGet.get('catalog_version') as { value: string } | undefined)?.value === catalog.generatedAt;

  const run = db.transaction(() => {
    for (const p of catalog.products) {
      const parentName = p.parentCategory ?? 'Other';
      const leafName = p.primaryCategory.name ?? parentName;
      const parentId = ensureCategory(parentName, null, uuidv5(`category:${parentName}`, NS));
      const categoryId =
        leafName === parentName
          ? parentId
          : ensureCategory(leafName, parentId, uuidv5(`category:${parentName}>${leafName}`, NS));

      if (!sameVersion) {
        upsertCatalog.run(
          p.slug, p.name, p.modelCode, p.family, categoryId, p.colour,
          p.listPricePaisa, p.originalPricePaisa,
          JSON.stringify(p.attrs ?? {}), JSON.stringify(p.specs ?? []),
          p.warranty ? JSON.stringify(p.warranty) : null,
          p.images.thumbnail, p.images.localThumbnail, p.sourceUrl, now, now,
        );
        delImages.run(p.slug);
        if (p.images.thumbnail || p.images.localThumbnail) {
          insImage.run(`${p.slug}:t`, p.slug, 'thumbnail', 0, p.images.thumbnail, p.images.localThumbnail);
        }
        p.images.gallery.forEach((url, i) => {
          insImage.run(`${p.slug}:g${i + 1}`, p.slug, 'gallery', i + 1, url, p.images.localGallery[i] ?? null);
        });
        res.catalogUpserted++;
      }

      if (!activate) continue;

      if (findByCatalog.get(p.slug)) {
        res.productsSkipped++;
        continue;
      }

      let code = p.modelCode ?? p.slug;
      if (p.modelCode && (modelCount.get(p.modelCode) ?? 0) > 1 && p.colour) code = `${p.modelCode} ${p.colour}`;
      if (modelTaken.get(code)) code = p.slug;

      const flatSpecs = Object.fromEntries(p.specs.flatMap(s => s.items.map(i => [i.label, i.value])));
      const inv = p.attrs['inverter'];
      const hasPrice = p.listPricePaisa != null;

      insProduct.run(
        uuidv5(`product:${p.slug}`, NS), categoryId, code, p.name,
        NON_SERIALIZED.has(leafName) ? 0 : 1,
        p.listPricePaisa ?? PLACEHOLDER_PRICE_PAISA,   // cost: no profit assumed until a real purchase cost is known
        p.listPricePaisa ?? PLACEHOLDER_PRICE_PAISA,
        hasPrice ? 1 : 0,                    // unpriced models stay hidden until priced
        leafName,
        inv === true ? 'Inverter' : inv === false ? 'Non-Inverter' : null,
        p.originalPricePaisa,
        p.warranty ? Object.entries(p.warranty).map(([k, v]) => `${k}: ${v}`).join('; ') : null,
        Object.keys(flatSpecs).length ? JSON.stringify(flatSpecs) : null,
        p.sourceUrl, p.slug, now, now,
      );
      res.productsCreated++;
    }

    if (!sameVersion) {
      metaSet.run('catalog_version', catalog.generatedAt);
      metaSet.run('attribute_defs', JSON.stringify(catalog.attributeDefs ?? []));
    }
    if (dryRun) throw new DryRunRollback();
  });

  try {
    run();
  } catch (e) {
    if (!(e instanceof DryRunRollback)) throw e;
  }
  return res;
}

/* ── CLI entry point ── */

function runCli(): void {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const activate = !args.includes('--no-activate');
  const dbIdx = args.indexOf('--db');
  const dbPath = dbIdx !== -1 && args[dbIdx + 1]
    ? args[dbIdx + 1]!
    : join(__dirname, '..', '..', '..', 'data', 'dawlance.sqlite');

  console.log(`Database: ${dbPath}`);
  if (dryRun) console.log('DRY RUN: nothing will be written');

  const db = openDatabase(dbPath);
  runMigrations(db);

  const result = seedCatalog(db, dryRun, activate);
  const count = (t: string) => (db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get() as { c: number }).c;
  const summary = dryRun
    ? null
    : {
        catalog_products: count('catalog_products'),
        catalog_images: count('catalog_images'),
        categories: count('categories'),
        products: count('products'),
      };
  db.close();

  console.log('\nResults:');
  console.log(`  Catalog rows written:   ${result.catalogUpserted}`);
  console.log(`  Categories created:     ${result.categoriesCreated}`);
  console.log(`  Products created:       ${result.productsCreated}`);
  console.log(`  Products already there: ${result.productsSkipped}`);
  if (summary) console.log('\nTable totals:', summary);
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) runCli();