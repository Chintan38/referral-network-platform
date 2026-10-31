import { describe, expect, it } from 'vitest';
import {
  compareSemver,
  defineModule,
  definePlugin,
  extractTemplateVariables,
  ManifestValidationError,
  validateManifest,
  validateSettingValue,
  type ModuleManifest,
  type SettingDefinition,
} from '../src/index.js';

function baseManifest(overrides: Partial<ModuleManifest> = {}): ModuleManifest {
  return {
    key: 'network',
    name: 'Network',
    version: '1.0.0',
    description: 'Gives, asks and introductions',
    kind: 'module',
    required: false,
    enabledByDefault: true,
    dependencies: [{ key: 'core', minVersion: '1.0.0' }],
    permissions: [
      { key: 'ask.moderate', description: 'Moderate asks', defaultRoles: ['ADMIN', 'SUPER_ADMIN'] },
    ],
    routes: [
      { method: 'GET', path: '/asks', description: 'List asks', public: true },
      {
        method: 'PATCH',
        path: '/admin/asks/:id',
        permission: 'ask.moderate',
        description: 'Moderate an ask',
      },
    ],
    ui: [
      { id: 'network.asks', slot: 'menu', label: 'Asks', href: '/asks' },
      {
        id: 'network.moderation',
        slot: 'adminPage',
        label: 'Ask moderation',
        href: '/admin/asks',
        permission: 'ask.moderate',
      },
      {
        id: 'network.stats',
        slot: 'dashboardWidget',
        label: 'My asks',
        component: 'network.stats',
      },
    ],
    settings: [
      {
        key: 'network.min_gives_before_ask',
        label: 'Minimum gives before asking',
        type: 'integer',
        default: 3,
        min: 0,
        max: 100,
      },
    ],
    migrations: ['20261101000000_network'],
    tables: ['asks', 'gives'],
    events: { emits: ['ask.matched'], handles: ['user.registered'] },
    messageTemplates: [
      {
        key: 'network.match',
        channel: 'EMAIL',
        locale: 'en',
        subject: 'New match for {{company}}',
        bodyText: 'Hello {{name}}, someone needs {{company}}.',
        variables: ['name', 'company'],
      },
    ],
    ...overrides,
  };
}

describe('validateManifest', () => {
  it('accepts a valid manifest', () => {
    expect(validateManifest(baseManifest())).toEqual([]);
  });

  it('rejects bad keys and versions', () => {
    const errors = validateManifest(baseManifest({ key: 'Network', version: '1.0' }));
    expect(errors).toContain('key "Network" is invalid');
    expect(errors).toContain('version "1.0" must be x.y.z');
  });

  it('rejects routes and ui that use undeclared permissions', () => {
    const errors = validateManifest(
      baseManifest({
        routes: [{ method: 'GET', path: '/x', permission: 'other.perm', description: 'x' }],
        ui: [{ id: 'network.x', slot: 'menu', label: 'X', href: '/x', permission: 'other.perm' }],
      }),
    );
    expect(errors).toContain('route "GET /x" uses undeclared permission "other.perm"');
    expect(errors).toContain('ui "network.x" uses undeclared permission "other.perm"');
  });

  it('rejects settings outside the module prefix and secret defaults', () => {
    const errors = validateManifest(
      baseManifest({
        settings: [
          { key: 'auth.otp_ttl', label: 'x', type: 'integer', default: 1 },
          { key: 'network.api_key', label: 'x', type: 'string', default: 'abc', secret: true },
        ],
      }),
    );
    expect(errors).toContain('setting "auth.otp_ttl" must start with one of: network');
    expect(errors).toContain('secret setting "network.api_key" must default to null');
  });

  it('rejects templates using undeclared variables', () => {
    const errors = validateManifest(
      baseManifest({
        messageTemplates: [
          {
            key: 'network.match',
            channel: 'EMAIL',
            locale: 'en',
            subject: 'Hi {{name}}',
            bodyText: 'Code {{code}}',
            variables: ['name'],
          },
        ],
      }),
    );
    expect(errors).toContain('template "network.match" uses undeclared variable "code"');
  });

  it('requires plugin tables to be prefixed with the plugin key', () => {
    const errors = validateManifest(
      baseManifest({
        key: 'crm-hubspot',
        kind: 'plugin',
        pluginType: 'crm-connector',
        tables: ['crm_hubspot_tokens', 'tokens'],
        permissions: [],
        routes: [],
        ui: [],
        settings: [],
        messageTemplates: [],
      }),
    );
    expect(errors).toEqual(['plugin table "tokens" must start with "crm_hubspot_"']);
  });
});

describe('validateSettingValue', () => {
  const intDef: SettingDefinition = {
    key: 'a.b',
    label: 'x',
    type: 'integer',
    default: 1,
    min: 1,
    max: 10,
  };

  it('validates integers with bounds', () => {
    expect(validateSettingValue(intDef, 5)).toBeNull();
    expect(validateSettingValue(intDef, 5.5)).toBe('a.b must be an integer');
    expect(validateSettingValue(intDef, 11)).toBe('a.b must be <= 10');
    expect(validateSettingValue(intDef, '5')).toBe('a.b must be a number');
    expect(validateSettingValue(intDef, null)).toBeNull();
  });

  it('validates enums, urls and emails', () => {
    const enumDef: SettingDefinition = {
      key: 'a.c',
      label: 'x',
      type: 'enum',
      default: 'smtp',
      options: [
        { value: 'smtp', label: 'SMTP' },
        { value: 'ses', label: 'SES' },
      ],
    };
    expect(validateSettingValue(enumDef, 'ses')).toBeNull();
    expect(validateSettingValue(enumDef, 'x')).toBe('a.c must be one of: smtp, ses');
    expect(validateSettingValue({ ...enumDef, type: 'url' }, 'ftp://x')).toBe(
      'a.c must be an http or https URL',
    );
    expect(validateSettingValue({ ...enumDef, type: 'email' }, 'nope')).toBe(
      'a.c must be a valid email address',
    );
  });

  it('validates string patterns and allows empty strings', () => {
    const colorDef: SettingDefinition = {
      key: 'a.color',
      label: 'x',
      type: 'string',
      default: '#000000',
      pattern: '^#[0-9a-fA-F]{6}$',
    };
    expect(validateSettingValue(colorDef, '#1d4ed8')).toBeNull();
    expect(validateSettingValue(colorDef, 'blue')).toBe('a.color has an invalid format');
    expect(validateSettingValue(colorDef, '')).toBeNull();
  });
});

describe('helpers', () => {
  it('compares versions', () => {
    expect(compareSemver('1.2.3', '1.2.3')).toBe(0);
    expect(compareSemver('1.10.0', '1.9.9')).toBe(1);
    expect(compareSemver('0.9.0', '1.0.0')).toBe(-1);
  });

  it('extracts template variables', () => {
    expect(extractTemplateVariables('Hi {{ name }}, {{{html}}} {{name}}')).toEqual([
      'name',
      'html',
    ]);
  });

  it('defineModule freezes valid manifests and throws for invalid ones', () => {
    const manifest = defineModule(baseManifest());
    expect(Object.isFrozen(manifest)).toBe(true);
    expect(Object.isFrozen(manifest.permissions[0])).toBe(true);
    expect(() => defineModule(baseManifest({ key: '' }))).toThrow(ManifestValidationError);
  });

  it('definePlugin requires plugin kind', () => {
    expect(() => definePlugin({ manifest: baseManifest(), register: () => ({}) })).toThrow(
      'kind must be "plugin"',
    );
  });
});
