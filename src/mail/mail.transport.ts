export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** The only thing the rest of the app depends on: swap the implementation freely. */
export abstract class MailTransport {
  abstract send(message: MailMessage): Promise<void>;
}
