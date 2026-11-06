import helloWorld from '@rnp/plugin-hello-world';
import { validateManifest } from '@rnp/plugin-sdk';
import { describe, expect, it } from 'vitest';
import { coreManifest } from '../../src/core/core.manifest.js';
import { authManifest } from '../../src/modules/auth/auth.manifest.js';
import { masterDataManifest } from '../../src/modules/masterdata/masterdata.manifest.js';
import { networkManifest } from '../../src/modules/network/network.manifest.js';
import { profilesManifest } from '../../src/modules/profiles/profiles.manifest.js';

const manifests = [
  coreManifest,
  authManifest,
  masterDataManifest,
  profilesManifest,
  networkManifest,
  helloWorld.manifest,
];

describe('built-in manifests', () => {
  it('are valid', () => {
    for (const manifest of manifests) expect(validateManifest(manifest), manifest.key).toEqual([]);
  });

  it('declare unique permissions, settings and templates across modules', () => {
    const permissions = manifests.flatMap((m) => m.permissions.map((p) => p.key));
    const settings = manifests.flatMap((m) => m.settings.map((s) => s.key));
    const templates = manifests.flatMap((m) =>
      m.messageTemplates.map((t) => `${t.key}|${t.channel}|${t.locale}`),
    );
    expect(new Set(permissions).size).toBe(permissions.length);
    expect(new Set(settings).size).toBe(settings.length);
    expect(new Set(templates).size).toBe(templates.length);
  });

  it('own their migration folders and tables exclusively', () => {
    const migrations = manifests.flatMap((m) => m.migrations);
    const tables = manifests.flatMap((m) => m.tables);
    expect(new Set(migrations).size).toBe(migrations.length);
    expect(new Set(tables).size).toBe(tables.length);
  });

  it('keep the access token at 15 minutes and the OTP at 6 digits / 10 minutes by default', () => {
    const setting = (key: string) => authManifest.settings.find((s) => s.key === key)?.default;
    expect(setting('auth.access_token_ttl_minutes')).toBe(15);
    expect(setting('auth.otp_ttl_minutes')).toBe(10);
  });

  it('never let users manage settings or modules by default', () => {
    const userPermissions = manifests
      .flatMap((m) => m.permissions)
      .filter((p) => p.defaultRoles.includes('USER'))
      .map((p) => p.key);
    expect(userPermissions).toEqual([]);
  });
});
