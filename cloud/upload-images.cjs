const { config } = require('dotenv');
const { resolve, basename, extname } = require('node:path');
const { readdirSync, writeFileSync } = require('node:fs');
const cloudinary = require('cloudinary').v2;

config({ path: resolve(__dirname, '.env') });

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const imagesDir = resolve(__dirname, '..', 'frontend', 'public', 'assets', 'products');

async function main() {
  const files = readdirSync(imagesDir).filter(f => /\.(webp|png|jpg|jpeg)$/i.test(f));
  console.log(`Found ${files.length} product images to upload\n`);

  const results = [];
  let uploaded = 0;
  let skipped = 0;
  let failed = 0;

  for (const file of files) {
    const publicId = 'dawlance/products/' + basename(file, extname(file));
    const filePath = resolve(imagesDir, file);

    try {
      // Check if already uploaded
      try {
        const existing = await cloudinary.api.resource(publicId);
        console.log(`  [SKIP] ${file} (already exists)`);
        results.push({ file, public_id: existing.public_id, url: existing.secure_url, status: 'existed' });
        skipped++;
        continue;
      } catch (e) {
        // Not found — upload it
      }

      const res = await cloudinary.uploader.upload(filePath, {
        public_id: publicId,
        folder: undefined, // public_id already includes the folder
        resource_type: 'image',
        overwrite: false,
        transformation: [{ quality: 'auto', fetch_format: 'auto' }],
      });
      console.log(`  [OK] ${file} -> ${res.secure_url}`);
      results.push({ file, public_id: res.public_id, url: res.secure_url, status: 'uploaded' });
      uploaded++;
    } catch (err) {
      console.error(`  [FAIL] ${file}: ${err.message}`);
      results.push({ file, status: 'failed', error: err.message });
      failed++;
    }
  }

  console.log(`\n=== Summary ===`);
  console.log(`Uploaded: ${uploaded}, Skipped: ${skipped}, Failed: ${failed}`);

  // Save mapping for later use
  const outputPath = resolve(__dirname, 'image-mapping.json');
  writeFileSync(outputPath, JSON.stringify(results, null, 2));
  console.log(`Mapping saved to ${outputPath}`);
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
