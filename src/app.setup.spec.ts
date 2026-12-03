import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureProxy } from './app.setup.js';

function fakeApp(hops: number) {
  const set = vi.fn();
  const app = { get: () => ({ get: () => hops }), set } as unknown as NestExpressApplication;
  return { app, set };
}

describe('configureProxy', () => {
  it('trusts the configured number of proxy hops', () => {
    const { app, set } = fakeApp(2);
    configureProxy(app);
    expect(set).toHaveBeenCalledWith('trust proxy', 2);
  });

  it('trusts nothing by default', () => {
    const { app, set } = fakeApp(0);
    configureProxy(app);
    expect(set).not.toHaveBeenCalled();
  });
});