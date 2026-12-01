import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { QueryFailedError } from 'typeorm';
import type { ErrorDetail } from './app.exception.js';

/** The body shape fixed by the OpenAPI `Error` schema. */
interface ErrorBody {
  error: { code: string; message: string; details?: ErrorDetail[] };
}

interface ErrorResult {
  status: number;
  body: ErrorBody;
  retryAfter?: number;
}

interface PgMapping {
  status: number;
  code: string;
  message: string;
}

/** PostgreSQL error codes that become a client error instead of a 500. */
const PG_ERROR_MAP: Record<string, PgMapping | undefined> = {
  // unique_violation (a safety net: services should check and throw EMAIL_TAKEN etc. first)
  '23505': {
    status: HttpStatus.CONFLICT,
    code: 'ALREADY_EXISTS',
    message: 'Resource already exists',
  },
  // foreign_key_violation / restrict_violation
  '23503': {
    status: HttpStatus.CONFLICT,
    code: 'HAS_RELATED_RECORDS',
    message: 'Operation blocked by related records',
  },
  '23001': {
    status: HttpStatus.CONFLICT,
    code: 'HAS_RELATED_RECORDS',
    message: 'Operation blocked by related records',
  },
};

/** Codes for Nest's built-in exceptions (guards, throttler, NotFoundException...). */
const STATUS_CODE_MAP: Record<number, string | undefined> = {
  [HttpStatus.BAD_REQUEST]: 'VALIDATION_ERROR',
  [HttpStatus.UNAUTHORIZED]: 'INVALID_TOKEN',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
};

/** Shape of what HttpException.getResponse() may hold. */
interface RawBody {
  code?: string;
  message?: string | string[];
  details?: ErrorDetail[];
  errorCode?: string;
  retryAfter?: number;
}

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const { status, body, retryAfter } = this.translate(exception);
    const res = host.switchToHttp().getResponse<Response>();
    if (retryAfter !== undefined) res.setHeader('Retry-After', String(retryAfter));
    res.status(status).json(body);
  }

  private translate(exception: unknown): ErrorResult {
    if (exception instanceof QueryFailedError) {
      const mapped = PG_ERROR_MAP[this.pgCode(exception)];
      if (mapped) {
        return this.result(mapped.status, mapped.code, mapped.message);
      }
    }

    if (exception instanceof HttpException)
      return this.fromHttpException(exception);

    this.logger.error(exception);
    return this.result(
      HttpStatus.INTERNAL_SERVER_ERROR,
      'INTERNAL_ERROR',
      'Unexpected error',
    );
  }

  private fromHttpException(exception: HttpException): ErrorResult {
    const status = exception.getStatus();
    const raw = exception.getResponse();
    const body: RawBody = typeof raw === 'object' ? (raw as RawBody) : {};

    // 1. our own AppException: code, message and details are already right
    if (body.code) {
      const result = this.result(status, body.code, this.text(body.message) ?? exception.message, body.details);
      return { ...result, retryAfter: body.retryAfter };
    }

    // 2. a validation pipe failure: message is a list like "phone: Invalid ..."
    if (status === HttpStatus.BAD_REQUEST && Array.isArray(body.message)) {
      return this.result(
        status,
        'VALIDATION_ERROR',
        'Some fields are invalid',
        body.message.flatMap(toDetails),
      );
    }

    // 3. the authentication guard: no credentials vs a bad or expired token
    if (status === HttpStatus.UNAUTHORIZED) {
      const code =
        body.errorCode === 'missing_credentials'
          ? 'UNAUTHENTICATED'
          : 'INVALID_TOKEN';
      return this.result(status, code, exception.message);
    }

    //  any other Nest exception: pick a code from the HTTP status
    const code = STATUS_CODE_MAP[status] ?? HttpStatus[status] ?? 'ERROR';
    if (status >= 500) this.logger.error(exception);
    return this.result(status, code, exception.message);
  }

  private result(
    status: number,
    code: string,
    message: string,
    details?: ErrorDetail[],
  ): ErrorResult {
    const error: ErrorBody['error'] = { code, message };
    if (details?.length) error.details = details; // only present when there is something to show
    return { status, body: { error } };
  }

  private text(message: string | string[] | undefined): string | undefined {
    return Array.isArray(message) ? message.join(', ') : message;
  }

  private pgCode(error: QueryFailedError): string {
    return (error.driverError as { code?: string } | undefined)?.code ?? '';
  }
}

/**
 * Zod's unknown-key message has no "path: " in front ('Unrecognized key: "foo"',
 * 'Unrecognized keys: "a", "b"'), but the contract needs a field on every
 * detail: one detail per key. Any other message goes through toDetail.
 */
function toDetails(entry: string): ErrorDetail[] {
  const unknown = /^Unrecognized keys?: (.+)$/s.exec(entry);
  if (unknown) {
    const keys = [...unknown[1].matchAll(/"([^"]*)"/g)].map((m) => m[1]);
    if (keys.length > 0) return keys.map((field) => ({ field, message: 'Unknown field' }));
  }
  return [toDetail(entry)];
}

/** "address.city: Invalid input" -> { field: "address.city", message: "Invalid input" } */
function toDetail(entry: string): ErrorDetail {
  const match = /^([^\s:]+): (.+)$/s.exec(entry);
  return match ? { field: match[1], message: match[2] } : { message: entry };
}
