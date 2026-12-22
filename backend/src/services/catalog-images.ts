import express, { type Express } from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Folders that may hold `products/<slug>/...` photos, best first. */
function candidates(): string[] {
  const resources = (process as unknown as { resourcesPath?: string }).resourcesPath;
  const list: (string | undefined)[] = [
    process.env['CATALOG_IMAGES_DIR'],                       // set by the desktop app
    resources ? path.join(resources, 'catalog-images') : undefined, // installed app
    path.resolve(here, '../../../assets/catalog-images'),    // dev (tsx)
    path.resolve(here, '../../../../assets/catalog-images'), // dev (compiled)
    path.resolve(here, '../../../data/catalog'),
    path.resolve(here, '../../../../data/catalog'),
    path.resolve(process.cwd(), 'assets/catalog-images'),
    path.resolve(process.cwd(), '../assets/catalog-images'),
    path.resolve(process.cwd(), 'data/catalog'),
    path.resolve(process.cwd(), '../data/catalog'),
  ];
  return list.filter((p): p is string => !!p);
}

let resolved: string | null | undefined;

export function catalogImagesDir(): string | null {
  if (resolved !== undefined) return resolved;
  resolved = null;
  for (const c of candidates()) {
    if (existsSync(path.join(c, 'products'))) { resolved = c; break; }
  }
  return resolved;
}

const cache = new Map<string, string | null>();

/** "products/<slug>/thumbnail/main.webp" -> "/catalog-images/products/..." if the file is bundled. */
export function localImageUrl(rel: string | null | undefined): string | null {
  if (!rel) return null;
  const hit = cache.get(rel);
  if (hit !== undefined) return hit;
  const dir = catalogImagesDir();
  const norm = rel.replace(/\\/g, '/');
  const url = dir && existsSync(path.join(dir, norm)) ? `/catalog-images/${norm}` : null;
  cache.set(rel, url);
  return url;
}

/** Serves only the products folder, so nothing else in the directory is exposed. */
export function mountCatalogImages(app: Express): void {
  const dir = catalogImagesDir();
  if (!dir) {
    console.warn('[catalog-images] no bundled photos found, using Cloudinary links');
    return;
  }
  console.log(`[catalog-images] serving photos from ${dir}`);
  app.use(
    '/catalog-images/products',
    express.static(path.join(dir, 'products'), { maxAge: '7d', index: false, dotfiles: 'deny' }),
  );
}
