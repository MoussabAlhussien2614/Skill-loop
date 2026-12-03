import { MailService } from './mail.service.js';
import type { MailMessage, MailTransport } from './mail.transport.js';

/** A ConfigService stand-in that answers per key, like the real one. */
const configWith = (values: Record<string, string>) =>
  ({ get: (key: string) => values[key] }) as never;
const config = configWith({ APP_URL: 'https://app.test/' });
const user = {
  email: 'sara@example.com',
  fullName: 'Sara',
  language: 'en' as const,
};

describe('MailService', () => {
  it('sends a verification link built from APP_URL', async () => {
    const send = vi
      .fn<(message: MailMessage) => Promise<void>>()
      .mockResolvedValue();
    const service = new MailService({ send } as MailTransport, config);

    await service.sendVerifyEmail(user, 'abc 123');

    const message = send.mock.calls[0][0];
    expect(message.to).toBe('sara@example.com');
    expect(message.text).toContain(
      'https://app.test/verify-email?token=abc%20123',
    );
  });

  it('never throws when the transport fails', async () => {
    const send = vi.fn().mockRejectedValue(new Error('smtp down'));
    const service = new MailService({ send } as MailTransport, config);

    await expect(
      service.sendPasswordReset(user, 'tok'),
    ).resolves.toBeUndefined();
  });

  it('writes email dates in MAIL_TIME_ZONE (the API stays UTC)', async () => {
    const send = vi
      .fn<(message: MailMessage) => Promise<void>>()
      .mockResolvedValue();
    const service = new MailService(
      { send } as MailTransport,
      configWith({ APP_URL: 'https://app.test/', MAIL_TIME_ZONE: 'Asia/Amman' }),
    );

    await service.sendSessionReminder(
      user,
      { id: 'b1', serviceTitle: 'IELTS speaking', pricePoints: 100 },
      'Reem',
      new Date('2026-12-02T17:00:00Z'),
    );

    expect(send.mock.calls[0][0].text).toContain('2026-12-02 20:00 Asia/Amman');
  });
});
