import { v2 as cloudinary } from 'cloudinary';
import type { PgPool } from '../db/pool.js';
import type { CloudConfig } from '../config/index.js';
import type { Logger } from '../utils/logger.js';

export class UploadService {
  private imageCache: Map<string, { urls: Record<string, string>; expiresAt: number }> = new Map();
  private static IMAGE_CACHE_TTL = 10 * 60 * 1000; // 10 minutes

  constructor(
    private readonly pool: PgPool,
    config: CloudConfig,
    private readonly logger: Logger,
  ) {
    cloudinary.config({
      cloud_name: config.cloudinaryCloudName,
      api_key: config.cloudinaryApiKey,
      api_secret: config.cloudinaryApiSecret,
    });
  }

  async upload(attachmentId: string, filePath: string): Promise<{ cloudUrl: string }> {
    const result = await cloudinary.uploader.upload(filePath, {
      public_id: `dawlance/attachments/${attachmentId}`,
      resource_type: 'image',
      overwrite: false,
    });

    const cloudUrl = result.secure_url;
    await this.pool.query(
      'UPDATE attachments SET cloud_url = $1, server_received_at = $2 WHERE id = $3',
      [cloudUrl, new Date().toISOString(), attachmentId],
    );

    this.logger.info(`Uploaded attachment ${attachmentId}`);
    return { cloudUrl };
  }

  async getProductImageUrls(): Promise<Record<string, string>> {
    const cached = this.imageCache.get('products');
    if (cached && cached.expiresAt > Date.now()) {
      return cached.urls;
    }

    try {
      const result = await cloudinary.api.resources({
        type: 'upload',
        prefix: 'dawlance/products/',
        max_results: 500,
        resource_type: 'image',
      });

      const urls: Record<string, string> = {};
      for (const resource of result.resources) {
        const filename = resource.public_id.replace('dawlance/products/', '');
        urls[filename] = cloudinary.url(resource.public_id, {
          secure: true,
          fetch_format: 'auto',
          quality: 'auto',
        });
      }

      this.imageCache.set('products', { urls, expiresAt: Date.now() + UploadService.IMAGE_CACHE_TTL });
      return urls;
    } catch (err) {
      this.logger.error(`Failed to list product images: ${(err as Error).message}`);
      return cached?.urls ?? {};
    }
  }

  buildImageUrl(publicId: string, width?: number): string {
    const transforms: Record<string, unknown> = { secure: true, fetch_format: 'auto', quality: 'auto' };
    if (width) {
      transforms.width = width;
      transforms.crop = 'limit';
    }
    return cloudinary.url(publicId, transforms);
  }
}
