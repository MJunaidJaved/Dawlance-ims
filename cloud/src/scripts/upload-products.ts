/**
 * Admin tool: uploads data/catalog/products/** to Cloudinary and records the resulting URLs.
 * Runs ONLY from the cloud workspace (the Cloudinary secret never leaves it).
 *
 *   npm run upload:products -w @dawlance/cloud -- --dry-run      count files, upload nothing
 *   npm run upload:products -w @dawlance/cloud -- --wipe-all     delete ALL public images first (asks to confirm)
 *   npm run upload:products -w @dawlance/cloud                   upload (resumable)
 *   --force                 re-upload products already in the cloud manifest
 *   --only slug1,slug2      only these products
 */
import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';
import { fileURLToPath } from 'url';
import { v2 as cloudinary } from 'cloudinary';
import { loadConfig } from '../config/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// cloud/src/scripts -> project root is three levels up
const CATALOG_DIR = path.resolve(__dirname, '../../../data/catalog');
const MANIFEST_FILE = path.join(CATALOG_DIR, 'images-manifest.json');
const CLOUD_MANIFEST_FILE = path.join(CATALOG_DIR, 'images-manifest.cloud.json');
const ROOT_FOLDER = 'dawlance/products';
const CONCURRENCY = 4;

const args = process.argv.slice(2);
const hasFlag = (f: string) => args.includes(f);
const getFlag = (f: string) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
const DRY = hasFlag('--dry-run');
const FORCE = hasFlag('--force');
const WIPE_ALL = hasFlag('--wipe-all');
const ONLY = getFlag('--only')?.split(',').map(s => s.trim()).filter(Boolean) ?? null;

type LocalEntry = { name: string; thumbnail: string; gallery: string[]; imageCount: number };
type Uploaded = { publicId: string; url: string; width: number; height: number; bytes: number; version: number };
type CloudEntry = { name: string; thumbnail: Uploaded; gallery: Uploaded[]; uploadedAt: string };

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function ask(q: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(q, a => { rl.close(); resolve(a); }));
}

async function pool<T>(items: T[], size: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => {
       while (i < items.length) { const x = items[i++] as T; await fn(x); }
  }));
}

async function wipeAllPublicImages() {
  const answer = await ask('Type DELETE ALL to remove every PUBLIC image from this Cloudinary account: ');
  if (answer.trim() !== 'DELETE ALL') { console.log('Cancelled.'); process.exit(0); }
  let total = 0;
  for (;;) {
    const r: any = await cloudinary.api.delete_all_resources({ resource_type: 'image', type: 'upload' });
    const n = Object.keys(r.deleted ?? {}).length;
    total += n;
    console.log(`  deleted ${n} (total ${total})`);
    if (!r.partial) break;
  }
  console.log('Done. (Private/authenticated assets are not touched by this.)');
}

async function uploadOne(rel: string, publicId: string): Promise<Uploaded> {
  const file = path.join(CATALOG_DIR, rel);
  if (!fs.existsSync(file)) throw new Error(`missing file ${rel}`);
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await cloudinary.uploader.upload(file, {
        public_id: publicId,
        overwrite: true,
        invalidate: true,
        resource_type: 'image',
        type: 'upload',
      });
      return { publicId: r.public_id, url: r.secure_url, width: r.width, height: r.height, bytes: r.bytes, version: r.version };
    } catch (e) {
      if (attempt >= 3) throw e;
      await sleep(1500 * attempt);
    }
  }
}

async function main() {
  const cfg = loadConfig();                       // the ONLY place credentials are read
  cloudinary.config({
    cloud_name: cfg.cloudinaryCloudName,
    api_key: cfg.cloudinaryApiKey,
    api_secret: cfg.cloudinaryApiSecret,
    secure: true,
  });
  console.log(`Cloudinary account: ${cfg.cloudinaryCloudName}`);

  if (!fs.existsSync(MANIFEST_FILE)) {
    console.error(`Manifest not found: ${MANIFEST_FILE}\nRun the image build first.`);
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf-8')) as Record<string, LocalEntry>;
  let slugs = Object.keys(manifest);
  if (ONLY) slugs = slugs.filter(s => ONLY.includes(s));

   const totalFiles = slugs.reduce((n, s) => n + 1 + manifest[s]!.gallery.length, 0);
  console.log(`${slugs.length} products, ${totalFiles} image files to upload.`);
  if (DRY) { console.log('(dry run: nothing uploaded or deleted)'); return; }

  if (WIPE_ALL) await wipeAllPublicImages();

  const cloud: Record<string, CloudEntry> =
    fs.existsSync(CLOUD_MANIFEST_FILE) && !WIPE_ALL
      ? JSON.parse(fs.readFileSync(CLOUD_MANIFEST_FILE, 'utf-8'))
      : {};

   const todo = slugs.filter(s => FORCE || WIPE_ALL || !cloud[s] || cloud[s]!.gallery.length !== manifest[s]!.gallery.length);
  console.log(`${slugs.length - todo.length} already uploaded, ${todo.length} to go.`);

  const failures: { slug: string; error: string }[] = [];
  let done = 0;

  await pool(todo, CONCURRENCY, async (slug) => {
        const m = manifest[slug]!;
    try {
      const thumbnail = await uploadOne(m.thumbnail, `${ROOT_FOLDER}/${slug}/thumbnail/main`);
      const gallery: Uploaded[] = [];
      for (let i = 0; i < m.gallery.length; i++) {
        const num = String(i + 1).padStart(2, '0');
        gallery.push(await uploadOne(m.gallery[i]!, `${ROOT_FOLDER}/${slug}/gallery/${num}`));
      }
      cloud[slug] = { name: m.name, thumbnail, gallery, uploadedAt: new Date().toISOString() };
      fs.writeFileSync(CLOUD_MANIFEST_FILE, JSON.stringify(cloud, null, 2));   // save progress after every product
    } catch (e) {
      failures.push({ slug, error: (e as Error).message });
      console.error(`  FAILED ${slug}: ${(e as Error).message}`);
    }
    done++;
    if (done % 10 === 0 || done === todo.length) console.log(`  ${done}/${todo.length} products`);
  });

  console.log('\n──────── UPLOAD REPORT ────────');
  console.log(`Products in cloud manifest: ${Object.keys(cloud).length}`);
  console.log(`Failed this run           : ${failures.length}`);
  failures.forEach(f => console.log(`  - ${f.slug}: ${f.error}`));
  const sample = Object.values(cloud)[0];
  if (sample) console.log(`Sample thumbnail URL      : ${sample.thumbnail.url}`);
  console.log(`Manifest written to       : ${CLOUD_MANIFEST_FILE}`);
  if (failures.length) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });