import {
  BadRequestException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { AppException } from './app.exception.js';
import { HttpErrorFilter } from './http-error.filter.js';

function run(exception: unknown) {
  const setHeader = vi.fn();
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({ getResponse: () => ({ status, setHeader }) }),
  };
  new HttpErrorFilter().catch(exception, host as never);
  return {
    status: status.mock.calls[0][0] as number,
    body: json.mock.calls[0][0] as unknown,
  };
}

describe('HttpErrorFilter', () => {
  it('keeps the code of an AppException', () => {
    expect(
      run(new AppException(409, 'EMAIL_TAKEN', 'This email is already used')),
    ).toEqual({
      status: 409,
      body: {
        error: { code: 'EMAIL_TAKEN', message: 'This email is already used' },
      },
    });
  });

  it('turns validation messages into VALIDATION_ERROR details', () => {
    const res = run(
      new BadRequestException([
        'phone: Phone number is invalid',
        'Unexpected thing',
      ]),
    );
    expect(res.status).toBe(HttpStatus.BAD_REQUEST);
    expect(res.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Some fields are invalid',
        details: [
          { field: 'phone', message: 'Phone number is invalid' },
          { message: 'Unexpected thing' },
        ],
      },
    });
  });

  it('maps built-in exceptions by status', () => {
    expect(run(new NotFoundException()).body).toMatchObject({
      error: { code: 'NOT_FOUND' },
    });
  });

  it('hides unknown errors behind a 500', () => {
    const res = run(new Error('db password is hunter2'));
    expect(res).toEqual({
      status: 500,
      body: { error: { code: 'INTERNAL_ERROR', message: 'Unexpected error' } },
    });
  });

  it('passes a detail value through (SRS 16: pointsNeeded, canRequestAt)', () => {
    const details = [
      {
        field: 'pointsNeeded',
        message: 'You need 110 more points',
        value: 110,
      },
    ];
    expect(
      run(
        new AppException(
          422,
          'INSUFFICIENT_POINTS',
          "You don't have enough points",
          details,
        ),
      ),
    ).toEqual({
      status: 422,
      body: {
        error: {
          code: 'INSUFFICIENT_POINTS',
          message: "You don't have enough points",
          details,
        },
      },
    });
  });

  it('sends Retry-After for rate limits', () => {
    const setHeader = vi.fn();
    const json = vi.fn();
    const res = { status: vi.fn().mockReturnValue({ json }), setHeader };
    const host = { switchToHttp: () => ({ getResponse: () => res }) };
    new HttpErrorFilter().catch(
      new AppException(429, 'RATE_LIMITED', 'Slow down', undefined, 42),
      host as never,
    );
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '42');
  });
});
