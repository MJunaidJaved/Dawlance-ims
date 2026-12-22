export class CloudError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 500,
  ) {
    super(message);
    this.name = 'CloudError';
  }
}

export class AuthError extends CloudError {
  constructor(message = 'Unauthorized') {
    super('AUTH_ERROR', message, 401);
  }
}

export class NotFoundError extends CloudError {
  constructor(entity: string, id: string) {
    super('NOT_FOUND', `${entity} ${id} not found`, 404);
  }
}

export class ConflictError extends CloudError {
  constructor(code: string, message: string) {
    super(code, message, 409);
  }
}
