import type { Request, Response } from 'express';
import type { AuthService } from '../services/auth.service.js';

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  login = async (req: Request, res: Response): Promise<void> => {
    const { username, password, deviceId } = req.body as {
      username: string;
      password: string;
      deviceId?: string;
    };
    const result = await this.authService.login(username, password, deviceId);
    res.status(200).json({ data: result });
  };

  logout = (req: Request, res: Response): void => {
    const token = req.headers.authorization?.replace('Bearer ', '');
    if (token) this.authService.logout(token);
    res.status(200).json({ data: { status: 'ok' } });
  };
}
