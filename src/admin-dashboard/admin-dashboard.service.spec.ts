import { pointsPerActiveMember } from './admin-dashboard.service.js';

describe('pointsPerActiveMember (SRS 3.6, ADM-01)', () => {
  it('divides and keeps 2 decimals', () => {
    expect(pointsPerActiveMember(58400, 640)).toBe(91.25);
    expect(pointsPerActiveMember(1000, 3)).toBe(333.33);
    expect(pointsPerActiveMember(2000, 3)).toBe(666.67);
  });

  it('is 0 when nobody was active, never a division by zero', () => {
    expect(pointsPerActiveMember(500, 0)).toBe(0);
    expect(pointsPerActiveMember(0, 0)).toBe(0);
  });
});
