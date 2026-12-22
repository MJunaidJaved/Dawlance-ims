import type { Permission } from '../auth/permissions.js';

export interface Actor {
  readonly userId: string;
  readonly deviceId: string;
  readonly branchId: string;
  readonly roleId: string;
  readonly permissions: readonly Permission[];
  readonly isOwner: boolean;
}

declare global {
  namespace Express {
    interface Request {
      actor?: Actor | undefined;
    }
  }
}
