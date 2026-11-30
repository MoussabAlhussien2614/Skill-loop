import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AppException } from '../common/app.exception.js';
import { RateLimiter } from '../common/rate-limiter.js';
import { User } from '../users/user.entity.js';
import { AuthService } from './auth.service.js';

const input = {
  fullName: 'Test Member',
  email: 'limit@example.com',
  phone: '+962791234567',
  password: 'Secret123',
  passwordConfirmation: 'Secret123',
};

describe('AuthService.register rate limit', () => {
  async function createService(limitPerHour: number) {
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        RateLimiter, // the real one: this test is about register calling it
        { provide: ConfigService, useValue: { get: () => limitPerHour } },
        // The first thing register does after the limiter is look the email up.
        // Failing here proves the request got past the limiter.
        {
          provide: getRepositoryToken(User),
          useValue: { find: vi.fn().mockRejectedValue(new Error('REACHED_DATABASE')) },
        },
      ],
    })
      .useMocker(() => ({})) // every other dependency is an empty stub
      .compile();
    return moduleRef.get(AuthService);
  }

  it('refuses the request after the configured number of registrations from one IP', async () => {
    const service = await createService(2);

    await expect(service.register(input, '1.1.1.1', 'en', null)).rejects.toThrow('REACHED_DATABASE');
    await expect(service.register(input, '1.1.1.1', 'en', null)).rejects.toThrow('REACHED_DATABASE');

    const third = service.register(input, '1.1.1.1', 'en', null);
    await expect(third).rejects.toBeInstanceOf(AppException);
    await expect(third).rejects.toMatchObject({ response: { code: 'RATE_LIMITED' } });
  });

  it('counts each IP separately', async () => {
    const service = await createService(1);
    await expect(service.register(input, '1.1.1.1', 'en', null)).rejects.toThrow('REACHED_DATABASE');
    await expect(service.register(input, '2.2.2.2', 'en', null)).rejects.toThrow('REACHED_DATABASE');
  });
});