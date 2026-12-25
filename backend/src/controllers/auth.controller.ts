import type { Request, Response } from 'express';
import type { AuthService } from '../services/auth.service.js';

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  login = async (req: Request, res: Response): Promise<void> => {
    // The sign-in screen is shared with the website, which sends `email`; on this PC the email is the username.
    const { username, email, password, deviceId } = req.body as {
      username?: string;
      email?: string;
      password: string;
      deviceId?: string;
    };
    const result = await this.authService.login(username ?? email ?? '', password, deviceId);
    res.status(200).json({ data: { ...result, user: { ...result.user, email: result.user.username } } });
  };

  logout = (req: Request, res: Response): void => {
    const token = req.headers.authorization?.replace('Bearer ', '');
    if (token) this.authService.logout(token);
    res.status(200).json({ data: { status: 'ok' } });
  };
}
