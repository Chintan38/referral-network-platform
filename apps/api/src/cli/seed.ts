import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { parseEnv } from '../config/env.js';
import { loadDotenv } from '../config/load-dotenv.js';
import { SettingsService } from '../core/settings/settings.service.js';
import { RolesService, SUPER_ADMIN_ROLE } from '../core/users/roles.service.js';
import { UsersService } from '../core/users/users.service.js';
import { MasterDataService } from '../modules/masterdata/masterdata.service.js';
import { ThemesService } from '../modules/cards/themes.service.js';
import { PlansService } from '../modules/payments/plans.service.js';
import { PointsHandlers } from '../modules/points/points.handlers.js';

/**
 * Idempotent first-boot seed:
 *  1. Syncs module manifests (roles, permissions, settings, templates) by booting the app context.
 *  2. Writes SEED_EMAIL_* / SEED_SMTP_* / SEED_RESEND_* / SEED_SES_* values into settings that an
 *     admin has not changed yet.
 *  3. Creates SEED_SUPER_ADMIN_EMAIL (if missing) and grants it SUPER_ADMIN.
 *  4. Adds default master data (industries, departments, seniority levels, cities, business
 *     groups) and starter companies with their common spellings, when they do not exist yet.
 *  5. Adds points ledger entries that past introductions should have earned.
 *  6. Adds the launch card themes (and updates them when their files have a newer version).
 *
 * Run: pnpm db:seed   (or in Docker: node dist/cli/seed.js)
 */
loadDotenv();
parseEnv();
const logger = new Logger('Seed');

const SETTING_SOURCES: Array<{ key: string; env: string; type: 'string' | 'number' | 'boolean' }> =
  [
    { key: 'email.provider', env: 'SEED_EMAIL_PROVIDER', type: 'string' },
    { key: 'email.from_address', env: 'SEED_EMAIL_FROM_ADDRESS', type: 'string' },
    { key: 'email.from_name', env: 'SEED_EMAIL_FROM_NAME', type: 'string' },
    { key: 'email.smtp_host', env: 'SEED_SMTP_HOST', type: 'string' },
    { key: 'email.smtp_port', env: 'SEED_SMTP_PORT', type: 'number' },
    { key: 'email.smtp_secure', env: 'SEED_SMTP_SECURE', type: 'boolean' },
    { key: 'email.smtp_user', env: 'SEED_SMTP_USER', type: 'string' },
    { key: 'email.smtp_password', env: 'SEED_SMTP_PASSWORD', type: 'string' },
    { key: 'email.resend_api_key', env: 'SEED_RESEND_API_KEY', type: 'string' },
    { key: 'email.ses_region', env: 'SEED_SES_REGION', type: 'string' },
    { key: 'email.ses_access_key_id', env: 'SEED_SES_ACCESS_KEY_ID', type: 'string' },
    { key: 'email.ses_secret_access_key', env: 'SEED_SES_SECRET_ACCESS_KEY', type: 'string' },
  ];

const app = await NestFactory.createApplicationContext(
  AppModule.forRoot({ http: false, workers: false }),
  {
    logger: ['error', 'warn', 'log'],
  },
);

try {
  const settings = app.get(SettingsService);
  const current = new Map(
    (await settings.listForAdmin()).flatMap((group) =>
      group.settings.map((s) => [s.key, s] as const),
    ),
  );
  const updates: Record<string, unknown> = {};
  for (const source of SETTING_SOURCES) {
    const raw = process.env[source.env];
    if (raw === undefined || raw === '') continue;
    const setting = current.get(source.key);
    if (!setting) continue;
    const untouched = setting.secret
      ? !setting.isSet
      : JSON.stringify(setting.value) === JSON.stringify(setting.defaultValue);
    if (!untouched) continue;
    updates[source.key] =
      source.type === 'number' ? Number(raw) : source.type === 'boolean' ? raw === 'true' : raw;
  }
  if (Object.keys(updates).length > 0) {
    await settings.update(updates, null);
    logger.log(`Settings written: ${Object.keys(updates).join(', ')}`);
  }

  const email = process.env.SEED_SUPER_ADMIN_EMAIL?.trim();
  if (email) {
    const users = app.get(UsersService);
    const roles = app.get(RolesService);
    const user =
      (await users.findByEmail(email)) ??
      (await users.register(email, { method: 'seed', status: 'ACTIVE' }));
    if (!user.userRoles.some((grant) => grant.role.key === SUPER_ADMIN_ROLE)) {
      await roles.grant(user.id, SUPER_ADMIN_ROLE, null);
      logger.log(`${email} is now a Super Admin`);
    } else {
      logger.log(`${email} is already a Super Admin`);
    }
  }

  const masterData = app.get(MasterDataService);
  const added = {
    ...(await masterData.seedReferenceData()),
    companies: await masterData.seedStarterCompanies(),
  };
  logger.log(
    `Master data added: ${Object.entries(added)
      .map(([list, count]) => `${list} ${count}`)
      .join(', ')}`,
  );

  logger.log(`Points ledger entries added: ${await app.get(PointsHandlers).rebuild()}`);

  const themes = await app.get(ThemesService).seedLaunchThemes();
  logger.log(`Card themes: ${themes.created} added, ${themes.updated} updated`);

  logger.log(`Plans added: ${await app.get(PlansService).seedDefaults()}`);
} finally {
  await app.close();
}
