import { MailService } from './mail.service.js';
import type { MailMessage, MailTransport } from './mail.transport.js';

const config = { get: () => 'https://app.test/' } as never;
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
});
