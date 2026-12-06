import { SmtpMailTransport } from './smtp-mail.transport.js';

const sendMail = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('nodemailer', () => ({
  default: { createTransport: vi.fn(() => ({ sendMail })) },
}));

describe('SmtpMailTransport', () => {
  const from = 'Skill Loop <mail@example.com>';
  const content = { subject: 'Booking reminder', html: '<p>Reminder</p>', text: 'Reminder' };
  const transport = new SmtpMailTransport({ host: 'smtp.example.com', port: 587, from });

  beforeEach(() => sendMail.mockClear());

  it.each(['reem@demo.skillloop.test', '  Reem@DEMO.SkillLoop.Test  '])(
    'skips SMTP for demo recipient %s',
    async (to) => {
      await transport.send({ ...content, to });
      expect(sendMail).not.toHaveBeenCalled();
    },
  );

  it.each(['member@example.com', 'member@demo.skillloop.test.example.com'])(
    'passes non-demo recipient %s to SMTP',
    async (to) => {
      await transport.send({ ...content, to });
      expect(sendMail).toHaveBeenCalledWith({ from, ...content, to });
    },
  );
});
