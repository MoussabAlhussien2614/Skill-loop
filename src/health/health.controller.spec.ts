import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('answers { status: "ok" }', () => {
    expect(new HealthController().check()).toEqual({ status: 'ok' });
  });
});
