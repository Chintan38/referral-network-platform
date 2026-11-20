import {
  EXTENSION_SLOTS,
  HTTP_METHODS,
  MESSAGE_CHANNELS,
  MODULE_KINDS,
  PLUGIN_TYPES,
  SETTING_TYPES,
  SYSTEM_ROLE_KEYS,
  type ModuleManifest,
  type SettingDefinition,
  type SettingValue,
} from './manifest.js';

export const MODULE_KEY_PATTERN = /^[a-z][a-z0-9-]{1,39}$/;
export const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const DOTTED_KEY_PATTERN = /^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TEMPLATE_VARIABLE_PATTERN = /\{\{\{?\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}?\}\}/g;

/** Returns -1, 0 or 1 comparing two x.y.z versions. */
export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

/** Variable names referenced as {{name}} or {{{name}}} in a template body. */
export function extractTemplateVariables(text: string): string[] {
  const names = new Set<string>();
  for (const match of text.matchAll(TEMPLATE_VARIABLE_PATTERN)) {
    if (match[1]) names.add(match[1]);
  }
  return [...names];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates a value against a setting definition.
 * Returns null when valid, otherwise a human readable error.
 * `null` is accepted for every type and means "not set".
 */
export function validateSettingValue(def: SettingDefinition, value: unknown): string | null {
  if (value === null) return null;
  switch (def.type) {
    case 'string':
    case 'text':
    case 'email':
    case 'url': {
      if (typeof value !== 'string') return `${def.key} must be a string`;
      if (def.min !== undefined && value.length < def.min) {
        return `${def.key} must be at least ${def.min} characters`;
      }
      if (def.max !== undefined && value.length > def.max) {
        return `${def.key} must be at most ${def.max} characters`;
      }
      if (def.pattern && value !== '' && !new RegExp(def.pattern).test(value)) {
        return `${def.key} has an invalid format`;
      }
      if (def.type === 'email' && value !== '' && !EMAIL_PATTERN.test(value)) {
        return `${def.key} must be a valid email address`;
      }
      if (def.type === 'url' && value !== '') {
        try {
          const url = new URL(value);
          if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            return `${def.key} must be an http or https URL`;
          }
        } catch {
          return `${def.key} must be a valid URL`;
        }
      }
      return null;
    }
    case 'integer':
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value))
        return `${def.key} must be a number`;
      if (def.type === 'integer' && !Number.isInteger(value))
        return `${def.key} must be an integer`;
      if (def.min !== undefined && value < def.min) return `${def.key} must be >= ${def.min}`;
      if (def.max !== undefined && value > def.max) return `${def.key} must be <= ${def.max}`;
      return null;
    }
    case 'boolean':
      return typeof value === 'boolean' ? null : `${def.key} must be true or false`;
    case 'enum': {
      const allowed = (def.options ?? []).map((o) => o.value);
      return typeof value === 'string' && allowed.includes(value)
        ? null
        : `${def.key} must be one of: ${allowed.join(', ')}`;
    }
    case 'json':
      return Array.isArray(value) || isPlainObject(value)
        ? null
        : `${def.key} must be a JSON object or array`;
    default:
      return `${def.key} has an unknown type`;
  }
}

/** Validates a manifest and returns a list of problems (empty when valid). */
export function validateManifest(manifest: ModuleManifest): string[] {
  const errors: string[] = [];
  const m = manifest;

  if (!MODULE_KEY_PATTERN.test(m.key)) errors.push(`key "${m.key}" is invalid`);
  if (!m.name.trim()) errors.push('name is required');
  if (!SEMVER_PATTERN.test(m.version)) errors.push(`version "${m.version}" must be x.y.z`);
  if (!MODULE_KINDS.includes(m.kind)) errors.push(`kind "${m.kind}" is invalid`);
  if (m.kind === 'plugin') {
    if (!m.pluginType || !PLUGIN_TYPES.includes(m.pluginType)) {
      errors.push('plugins must declare a valid pluginType');
    }
    if (m.required) errors.push('plugins cannot be required');
    const prefix = `${m.key.replace(/-/g, '_')}_`;
    for (const table of m.tables) {
      if (!table.startsWith(prefix)) {
        errors.push(`plugin table "${table}" must start with "${prefix}"`);
      }
    }
  }
  if (m.required && !m.enabledByDefault) errors.push('required modules must be enabled by default');

  for (const dep of m.dependencies) {
    if (!MODULE_KEY_PATTERN.test(dep.key)) errors.push(`dependency key "${dep.key}" is invalid`);
    if (dep.key === m.key) errors.push('a module cannot depend on itself');
    if (dep.minVersion !== undefined && !SEMVER_PATTERN.test(dep.minVersion)) {
      errors.push(`dependency "${dep.key}" minVersion must be x.y.z`);
    }
  }

  const permissionKeys = new Set<string>();
  for (const p of m.permissions) {
    if (!DOTTED_KEY_PATTERN.test(p.key)) errors.push(`permission "${p.key}" is invalid`);
    if (permissionKeys.has(p.key)) errors.push(`permission "${p.key}" is duplicated`);
    permissionKeys.add(p.key);
    for (const role of p.defaultRoles) {
      if (!SYSTEM_ROLE_KEYS.includes(role)) {
        errors.push(`permission "${p.key}" has unknown default role "${role}"`);
      }
    }
  }

  const routeKeys = new Set<string>();
  for (const r of m.routes) {
    if (!HTTP_METHODS.includes(r.method)) errors.push(`route method "${r.method}" is invalid`);
    if (!r.path.startsWith('/')) errors.push(`route path "${r.path}" must start with /`);
    const routeKey = `${r.method} ${r.path}`;
    if (routeKeys.has(routeKey)) errors.push(`route "${routeKey}" is duplicated`);
    routeKeys.add(routeKey);
    if (r.permission && !permissionKeys.has(r.permission)) {
      errors.push(`route "${routeKey}" uses undeclared permission "${r.permission}"`);
    }
    if (r.permission && r.public) errors.push(`route "${routeKey}" cannot be public and protected`);
  }

  const uiIds = new Set<string>();
  for (const ext of m.ui) {
    if (!EXTENSION_SLOTS.includes(ext.slot)) errors.push(`ui "${ext.id}" has invalid slot`);
    if (!ext.id.startsWith(`${m.key}.`))
      errors.push(`ui id "${ext.id}" must start with "${m.key}."`);
    if (uiIds.has(ext.id)) errors.push(`ui id "${ext.id}" is duplicated`);
    uiIds.add(ext.id);
    if (ext.permission && !permissionKeys.has(ext.permission)) {
      errors.push(`ui "${ext.id}" uses undeclared permission "${ext.permission}"`);
    }
    const navigational =
      ext.slot === 'menu' ||
      ext.slot === 'adminPage' ||
      ext.slot === 'superAdminPage' ||
      ext.slot === 'settingsPage';
    if (navigational && !ext.href) errors.push(`ui "${ext.id}" needs an href`);
    if (!navigational && !ext.component) errors.push(`ui "${ext.id}" needs a component`);
  }

  const prefixes = m.settingsPrefixes ?? [m.key];
  const settingKeys = new Set<string>();
  for (const s of m.settings) {
    if (!DOTTED_KEY_PATTERN.test(s.key)) errors.push(`setting "${s.key}" is invalid`);
    if (!prefixes.some((prefix) => s.key.startsWith(`${prefix}.`))) {
      errors.push(`setting "${s.key}" must start with one of: ${prefixes.join(', ')}`);
    }
    if (settingKeys.has(s.key)) errors.push(`setting "${s.key}" is duplicated`);
    settingKeys.add(s.key);
    if (!SETTING_TYPES.includes(s.type)) errors.push(`setting "${s.key}" has invalid type`);
    if (s.secret && s.public) errors.push(`setting "${s.key}" cannot be secret and public`);
    if (s.type === 'enum' && (!s.options || s.options.length === 0)) {
      errors.push(`setting "${s.key}" of type enum needs options`);
    }
    if (s.secret && s.default !== null)
      errors.push(`secret setting "${s.key}" must default to null`);
    if (s.pattern !== undefined) {
      try {
        new RegExp(s.pattern);
      } catch {
        errors.push(`setting "${s.key}" has an invalid pattern`);
      }
    }
    const valueError = validateSettingValue(s, s.default as SettingValue);
    if (valueError) errors.push(`default of ${valueError}`);
  }

  const templateKeys = new Set<string>();
  for (const t of m.messageTemplates) {
    if (!t.key.startsWith(`${m.key}.`))
      errors.push(`template "${t.key}" must start with "${m.key}."`);
    if (!MESSAGE_CHANNELS.includes(t.channel))
      errors.push(`template "${t.key}" has invalid channel`);
    const id = `${t.key}|${t.channel}|${t.locale}`;
    if (templateKeys.has(id)) errors.push(`template "${id}" is duplicated`);
    templateKeys.add(id);
    if (t.channel === 'EMAIL' && !t.subject)
      errors.push(`email template "${t.key}" needs a subject`);
    const used = [
      ...extractTemplateVariables(t.subject ?? ''),
      ...extractTemplateVariables(t.bodyText),
      ...extractTemplateVariables(t.bodyHtml ?? ''),
    ];
    for (const name of used) {
      if (!t.variables.includes(name)) {
        errors.push(`template "${t.key}" uses undeclared variable "${name}"`);
      }
    }
  }

  for (const name of [...m.events.emits, ...m.events.handles]) {
    if (!DOTTED_KEY_PATTERN.test(name)) errors.push(`event name "${name}" is invalid`);
  }

  return errors;
}

export class ManifestValidationError extends Error {
  constructor(
    public readonly moduleKey: string,
    public readonly problems: string[],
  ) {
    super(`Invalid manifest for "${moduleKey}": ${problems.join('; ')}`);
    this.name = 'ManifestValidationError';
  }
}
