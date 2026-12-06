import type { DataSource } from 'typeorm';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  const query = vi.fn();
  const health = new HealthController({ query } as unknown as DataSource);

  beforeEach(() => {
    query.mockReset();
  });

  it('reports liveness without using the database', () => {
    expect(health.check()).toEqual({ status: 'ok' });
    expect(query).not.toHaveBeenCalled();
  });

  it('reports readiness when PostgreSQL answers', async () => {
    query.mockResolvedValueOnce([{ '?column?': 1 }]);
    await expect(health.ready()).resolves.toEqual({ status: 'ok' });
    expect(query).toHaveBeenCalledWith('SELECT 1');
  });

  it('reports 503 without leaking the underlying error', async () => {
    query.mockRejectedValueOnce(new Error('internal connection detail'));
    await expect(health.ready()).rejects.toMatchObject({
      status: 503,
      response: { code: 'SERVICE_UNAVAILABLE', message: 'Database is unavailable' },
    });
  });
});
