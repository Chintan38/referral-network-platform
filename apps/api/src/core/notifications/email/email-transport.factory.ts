import { Inject, Injectable } from '@nestjs/common';
import type { Env } from '../../../config/env.js';
import { SettingsService } from '../../settings/settings.service.js';
import { ENV } from '../../tokens.js';
import {
  LogEmailTransport,
  ResendEmailTransport,
  SesEmailTransport,
  SmtpEmailTransport,
  type EmailTransport,
} from './email-transport.js';

/** Builds the email transport selected by the `email.provider` setting. */
@Injectable()
export class EmailTransportFactory {
  private cached: { signature: string; transport: EmailTransport } | null = null;

  constructor(
    private readonly settings: SettingsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Returns null when the selected provider is missing required configuration. */
  async create(): Promise<EmailTransport | null> {
    const provider = await this.settings.getString('email.provider');
    let signature: string;
    let build: () => EmailTransport;

    switch (provider) {
      case 'smtp': {
        const config = {
          host: await this.settings.getString('email.smtp_host'),
          port: await this.settings.getNumber('email.smtp_port'),
          secure: await this.settings.getBoolean('email.smtp_secure'),
          user: await this.settings.getString('email.smtp_user'),
          password: (await this.settings.get<string | null>('email.smtp_password')) ?? null,
        };
        if (!config.host) return null;
        signature = `smtp:${JSON.stringify(config)}`;
        build = () => new SmtpEmailTransport(config);
        break;
      }
      case 'resend': {
        const apiKey = await this.settings.get<string | null>('email.resend_api_key');
        if (!apiKey) return null;
        signature = `resend:${apiKey}`;
        build = () => new ResendEmailTransport(apiKey);
        break;
      }
      case 'ses': {
        const region = await this.settings.getString('email.ses_region');
        const accessKeyId = await this.settings.get<string | null>('email.ses_access_key_id');
        const secretAccessKey = await this.settings.get<string | null>(
          'email.ses_secret_access_key',
        );
        if (!region || !accessKeyId || !secretAccessKey) return null;
        signature = `ses:${region}:${accessKeyId}:${secretAccessKey}`;
        build = () => new SesEmailTransport({ region, accessKeyId, secretAccessKey });
        break;
      }
      case 'log':
        signature = 'log';
        build = () => new LogEmailTransport(this.env.NODE_ENV === 'production');
        break;
      default:
        return null;
    }

    if (this.cached?.signature !== signature) {
      this.cached = { signature, transport: build() };
    }
    return this.cached.transport;
  }
}
