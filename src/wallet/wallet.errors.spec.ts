import { insufficientPoints } from './wallet.errors.js';

describe('insufficientPoints', () => {
  it('is 422 INSUFFICIENT_POINTS with pointsNeeded as the detail value (SRS 16, v1.3.1)', () => {
    const error = insufficientPoints(110);
    expect(error.getStatus()).toBe(422);
    expect(error.getResponse()).toEqual({
      code: 'INSUFFICIENT_POINTS',
      message: "You don't have enough points",
      details: [
        {
          field: 'pointsNeeded',
          message: 'You need 110 more points',
          value: 110,
        },
      ],
    });
  });
});
