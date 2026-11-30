import { HttpStatus } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';

/**
 * 422 INSUFFICIENT_POINTS with `pointsNeeded` in the details, so the frontend
 * can open the "Buy points" popup (SRS 16, v1.3.1; BOOK-02).
 */
export function insufficientPoints(pointsNeeded: number): AppException {
  return new AppException(
    HttpStatus.UNPROCESSABLE_ENTITY,
    'INSUFFICIENT_POINTS',
    "You don't have enough points",
    [
      {
        field: 'pointsNeeded',
        message: `You need ${pointsNeeded} more points`,
        value: pointsNeeded,
      },
    ],
  );
}
