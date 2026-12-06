import nodemailer, { type Transporter } from 'nodemailer';
import { DEMO_EMAIL_DOMAIN } from '../common/demo-email-domain.js';
import { type MailMessage, MailTransport } from './mail.transport.js';

export interface SmtpOptions {
  host: string;
  port: number;
  user?: string;
  password?: string;
  from: string;
}

export class SmtpMailTransport extends MailTransport {
  private readonly transporter: Transporter;

  constructor(private readonly options: SmtpOptions) {
    super();
    this.transporter = nodemailer.createTransport({
      host: options.host,
      port: options.port,
      secure: options.port === 465,
      auth: options.user
        ? { user: options.user, pass: options.password }
        : undefined,
    });
  }

  async send(message: MailMessage): Promise<void> {
    if (message.to.trim().toLowerCase().endsWith(`@${DEMO_EMAIL_DOMAIN}`)) return;
    await this.transporter.sendMail({ from: this.options.from, ...message });
  }
}
