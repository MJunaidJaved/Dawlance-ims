import type { Request, Response } from 'express';
import type { UploadService } from '../services/upload.service.js';

export class UploadController {
  constructor(private readonly service: UploadService) {}

  upload = async (req: Request, res: Response): Promise<void> => {
    const { attachmentId, localPath } = req.body as { attachmentId: string; localPath: string };
    const result = await this.service.upload(attachmentId, localPath);
    res.status(200).json({ data: result });
  };

  getProductImages = async (_req: Request, res: Response): Promise<void> => {
    const urls = await this.service.getProductImageUrls();
    res.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    res.status(200).json({ data: urls });
  };
}
