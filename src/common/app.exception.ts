import { HttpException } from '@nestjs/common';

export interface ErrorDetail {
  field?: string;
  message: string;
  /**
   * Optional number or date the frontend acts on (SRS 16, v1.3.1):
   * `pointsNeeded` for INSUFFICIENT_POINTS, `canRequestAt` for BADGE_REAPPLY_TOO_SOON.
   */
  value?: number | string;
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
