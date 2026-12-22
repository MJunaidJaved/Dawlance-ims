export abstract class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  protected constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.details = details;
    Error.captureStackTrace?.(this, new.target);
  }
}

export class ValidationError extends AppError {
  constructor(code: string, message: string, details?: unknown) {
    super(400, code, message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(entity: string, id: string) {
    super(404, 'NOT_FOUND', `${entity} ${id} not found`, { entity, id });
  }
}

export class PermissionError extends AppError {
  constructor(permission: string) {
    super(403, 'PERMISSION_DENIED', `Missing permission: ${permission}`, {
      permission,
    });
  }
}

export class AuthError extends AppError {
  constructor(code: string = 'UNAUTHENTICATED', message: string = 'Authentication required') {
    super(401, code, message);
  }
}

export class ConflictError extends AppError {
  constructor(code: string, message: string, details?: unknown) {
    super(409, code, message, details);
  }
}

export class DeviceLockedError extends AppError {
  constructor(hours: number) {
    super(
      423,
      'DEVICE_OFFLINE_LIMIT_EXCEEDED',
      `Device offline longer than ${hours}h`,
      { maxOfflineHours: hours },
    );
  }
}

export class InternalError extends AppError {
  constructor(message: string = 'Internal server error') {
    super(500, 'INTERNAL_ERROR', message);
  }
}
