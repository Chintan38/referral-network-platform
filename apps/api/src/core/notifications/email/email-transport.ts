import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import { Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';

export interface OutgoingEmail {
  from: string;
  to: string;
  replyTo: string | null;
  subject: string;
  text: string;
  html: string | null;
}

export interface EmailTransport {
  readonly name: string;
  send(email: OutgoingEmail): Promise<{ messageId: string | null }>;
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string | null;
}

export class SmtpEmailTransport implements EmailTransport {
  readonly name = 'smtp';
  private readonly transporter: Transporter;

  constructor(config: SmtpConfig) {
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      ...(config.user ? { auth: { user: config.user, pass: config.password ?? '' } } : {}),
    });
  }

  async send(email: OutgoingEmail): Promise<{ messageId: string | null }> {
    const info = await this.transporter.sendMail({
      from: email.from,
      to: email.to,
      ...(email.replyTo ? { replyTo: email.replyTo } : {}),
      subject: email.subject,
      text: email.text,
      ...(email.html ? { html: email.html } : {}),
    });
    return { messageId: info.messageId ?? null };
  }
}

export class ResendEmailTransport implements EmailTransport {
  readonly name = 'resend';

  constructor(private readonly apiKey: string) {}

  async send(email: OutgoingEmail): Promise<{ messageId: string | null }> {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: email.from,
        to: [email.to],
        subject: email.subject,
        text: email.text,
        ...(email.html ? { html: email.html } : {}),
        ...(email.replyTo ? { reply_to: email.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`Resend responded with HTTP ${response.status}: ${body.slice(0, 300)}`);
    }
    const body = (await response.json()) as { id?: string };
    return { messageId: body.id ?? null };
  }
}

export interface SesConfig {
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export class SesEmailTransport implements EmailTransport {
  readonly name = 'ses';
  private readonly client: SESv2Client;

  constructor(config: SesConfig) {
    this.client = new SESv2Client({
      region: config.region,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }

  async send(email: OutgoingEmail): Promise<{ messageId: string | null }> {
    const result = await this.client.send(
      new SendEmailCommand({
        FromEmailAddress: email.from,
        Destination: { ToAddresses: [email.to] },
        ...(email.replyTo ? { ReplyToAddresses: [email.replyTo] } : {}),
        Content: {
          Simple: {
            Subject: { Data: email.subject, Charset: 'UTF-8' },
            Body: {
              Text: { Data: email.text, Charset: 'UTF-8' },
              ...(email.html ? { Html: { Data: email.html, Charset: 'UTF-8' } } : {}),
            },
          },
        },
      }),
    );
    return { messageId: result.MessageId ?? null };
  }
}

/**
 * Writes emails to the log instead of sending them. Outside production the full text is logged
 * (so sign-in codes are visible during development); in production only the recipient domain.
 */
export class LogEmailTransport implements EmailTransport {
  readonly name = 'log';
  private readonly logger = new Logger('EmailLog');

  constructor(private readonly production: boolean) {}

  async send(email: OutgoingEmail): Promise<{ messageId: string | null }> {
    if (this.production) {
      this.logger.warn(
        `Email to *@${email.to.split('@')[1] ?? ''} suppressed: email.provider is "log"`,
      );
    } else {
      this.logger.log(`To: ${email.to}\nSubject: ${email.subject}\n\n${email.text}`);
    }
    return { messageId: null };
  }
}
