import { HttpException } from '@nestjs/common';

export interface ErrorDetail {
  field?: string;
  message: string;
}

/**
 * Domain error with a stable code from the OpenAPI table.
 * Usage: throw new AppException(409, 'EMAIL_TAKEN', 'This email is already used');
 */
export class AppException extends HttpException {
  constructor(
    status: number,
    code: string,
    message: string,
    details?: ErrorDetail[],
    retryAfterSeconds?: number,
  ) {
    super({ code, message, details, retryAfter: retryAfterSeconds }, status);
  }
}
