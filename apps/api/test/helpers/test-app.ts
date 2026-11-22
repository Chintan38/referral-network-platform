import type { DynamicModule, Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Redis } from 'ioredis';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/bootstrap.js';
import { parseEnv } from '../../src/config/env.js';
import type { Db } from '../../src/core/database/prisma.js';
import type {
  EmailTransport,
  OutgoingEmail,
} from '../../src/core/notifications/email/email-transport.js';
import { EmailTransportFactory } from '../../src/core/notifications/email/email-transport.factory.js';
import { SettingsService } from '../../src/core/settings/settings.service.js';
import { FileStorage, MemoryFileStorage } from '../../src/core/storage/file-storage.js';
import { PRISMA } from '../../src/core/tokens.js';
import { RolesService } from '../../src/core/users/roles.service.js';

export const WEB_ORIGIN = 'http://localhost:3000';

/** Captures emails instead of sending them. */
export class MemoryEmailTransport implements EmailTransport {
  readonly name = 'memory';
  readonly sent: OutgoingEmail[] = [];

  async send(email: OutgoingEmail): Promise<{ messageId: string | null }> {
    this.sent.push(email);
    return { messageId: `memory-${this.sent.length}` };
  }

  to(address: string): OutgoingEmail[] {
    return this.sent.filter((email) => email.to === address);
  }

  async waitForCode(address: string, previousCount = 0): Promise<string> {
    const email = await waitFor(() => this.to(address)[previousCount], `OTP email to ${address}`);
    const match = /\b(\d{6})\b/.exec(email.text);
    if (!match?.[1]) throw new Error('No 6-digit code in email');
    return match[1];
  }
}

export async function waitFor<T>(
  probe: () => T | undefined | null | false | Promise<T | undefined | null | false>,
  what: string,
  timeoutMs = 10_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Empties every table of the test database and the test Redis database. */
export async function resetState(): Promise<void> {
  const database = new URL(process.env.DATABASE_URL as string).pathname.slice(1);
  if (!database.includes('test')) {
    throw new Error(
      `Refusing to empty "${database}": e2e tests only run against a database whose name contains "test"`,
    );
  }
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'",
    );
    if (rows.length > 0) {
      await client.query(
        `TRUNCATE TABLE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`,
      );
    }
  } finally {
    await client.end();
  }
  const redis = new Redis(process.env.REDIS_URL as string);
  await redis.flushdb();
  redis.disconnect();
}

export interface SignedIn {
  userId: string;
  email: string;
  accessToken: string;
  /** "name=value" of the refresh cookie, ready for a Cookie header. */
  cookie: string;
}

export class TestContext {
  constructor(
    readonly app: NestExpressApplication,
    readonly mail: MemoryEmailTransport,
    readonly files: MemoryFileStorage,
  ) {}

  get http() {
    return request(this.app.getHttpServer());
  }

  get db(): Db {
    return this.app.get<Db>(PRISMA);
  }

  get settings(): SettingsService {
    return this.app.get(SettingsService);
  }

  /** Full email OTP sign-in. Registers the user when the email is new. */
  async signIn(email: string): Promise<SignedIn> {
    const before = this.mail.to(email).length;
    await this.http.post('/v1/auth/otp/request').send({ email }).expect(202);
    const code = await this.mail.waitForCode(email, before);
    const res = await this.http
      .post('/v1/auth/otp/verify')
      .set('origin', WEB_ORIGIN)
      .send({ email, code })
      .expect(200);
    return {
      userId: res.body.user.id,
      email,
      accessToken: res.body.accessToken,
      cookie: refreshCookie(res.headers['set-cookie']),
    };
  }

  async signInAsSuperAdmin(email: string): Promise<SignedIn> {
    const first = await this.signIn(email);
    await this.app.get(RolesService).grant(first.userId, 'SUPER_ADMIN', null);
    return first;
  }

  async close(): Promise<void> {
    await this.app.close();
  }
}

export function refreshCookie(header: string | string[] | undefined): string {
  const list = Array.isArray(header) ? header : header ? [header] : [];
  const cookie = list.find((c) => c.startsWith('rnp_refresh='));
  if (!cookie) throw new Error('Refresh cookie not set');
  return cookie.split(';')[0] as string;
}

export async function createTestApp(
  extra: Array<Type<unknown> | DynamicModule> = [],
): Promise<TestContext> {
  await resetState();
  const mail = new MemoryEmailTransport();
  const files = new MemoryFileStorage();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot({ http: true, workers: true }, extra)],
  })
    .overrideProvider(EmailTransportFactory)
    .useValue({ create: async () => mail })
    .overrideProvider(FileStorage)
    .useValue(files)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: ['error'],
    rawBody: true,
  });
  configureApp(app, parseEnv());
  app.enableShutdownHooks();
  await app.init();
  const ctx = new TestContext(app, mail, files);
  await ctx.settings.update(
    {
      'auth.otp_max_requests_per_ip_per_hour': 10_000,
      'auth.otp_max_verifications_per_ip_per_hour': 10_000,
      'email.provider': 'smtp',
    },
    null,
  );
  return ctx;
}
