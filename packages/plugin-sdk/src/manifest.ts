/**
 * Module and plugin manifest types.
 *
 * Every feature of the platform (Auth, Network, Groups, Points, ...) and every installable
 * plugin describes itself with a ModuleManifest. The core reads manifests at boot to:
 *  - register the module in the `modules` table (version, enabled flag),
 *  - create permissions and grant them to the default system roles,
 *  - create default settings rows and validate setting changes,
 *  - create default message templates,
 *  - expose UI extensions (menu items, dashboard widgets, admin pages, ...) to the web app,
 *  - document the API routes, owned tables, migrations and events of the module.
 */

export const SYSTEM_ROLE_KEYS = ['SUPER_ADMIN', 'ADMIN', 'USER'] as const;
export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

export const MODULE_KINDS = ['core', 'module', 'plugin'] as const;
export type ModuleKind = (typeof MODULE_KINDS)[number];

export const PLUGIN_TYPES = [
  'payment-provider',
  'notification-channel',
  'crm-connector',
  'card-theme-pack',
  'analytics-widget',
  'ai-feature',
  'import-export',
  /** Adds menu items, dashboard widgets or pages only. */
  'ui-extension',
] as const;
export type PluginType = (typeof PLUGIN_TYPES)[number];

export interface PermissionDefinition {
  /** Dot-separated key, for example `ask.moderate`. */
  key: string;
  description: string;
  /** System roles that receive this permission when it is first created. */
  defaultRoles: SystemRoleKey[];
}

export const SETTING_TYPES = [
  'string',
  'text',
  'email',
  'url',
  'integer',
  'number',
  'boolean',
  'enum',
  'json',
] as const;
export type SettingType = (typeof SETTING_TYPES)[number];

export type SettingValue =
  string | number | boolean | null | SettingValue[] | { [key: string]: SettingValue };

export interface SettingOption {
  value: string;
  label: string;
}

export interface SettingDefinition {
  /** Unique key. Must start with one of the manifest settingsPrefixes followed by a dot. */
  key: string;
  label: string;
  description?: string;
  type: SettingType;
  default: SettingValue;
  /** Allowed values for `enum` settings. */
  options?: SettingOption[];
  /** Minimum value for numbers, minimum length for strings. */
  min?: number;
  /** Maximum value for numbers, maximum length for strings. */
  max?: number;
  /** Regular expression (JavaScript syntax, anchored by the author) that non-empty strings must match. */
  pattern?: string;
  /** Secret values are stored encrypted and never returned by the API. */
  secret?: boolean;
  /** Public values are readable without authentication (never combined with secret). */
  public?: boolean;
  /** Group heading on the auto-generated settings page. */
  group?: string;
  order?: number;
}

export const EXTENSION_SLOTS = [
  'menu',
  'dashboardWidget',
  'profileTab',
  'cardSection',
  'adminPage',
  'superAdminPage',
  'settingsPage',
] as const;
export type ExtensionSlot = (typeof EXTENSION_SLOTS)[number];

export interface UiExtension {
  /** Globally unique id, conventionally `<moduleKey>.<name>`. */
  id: string;
  slot: ExtensionSlot;
  label: string;
  /** Route in the web app for navigational slots. */
  href?: string;
  /** Icon name from the lucide icon set. */
  icon?: string;
  /** Permission required to see the extension. Omit for every signed-in user. */
  permission?: string;
  order?: number;
  /** Component key resolved by the web app's widget registry (dashboard widgets, card sections, profile tabs). */
  component?: string;
  size?: 'sm' | 'md' | 'lg' | 'full';
}

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export interface ApiRouteDefinition {
  method: HttpMethod;
  /** Path below /v1, for example `/auth/otp/request`. Parameters use the `:name` form. */
  path: string;
  /** Required permission. Omit when the route only needs a signed-in user or is public. */
  permission?: string;
  /** True when the route does not require authentication. */
  public?: boolean;
  description: string;
}

export const MESSAGE_CHANNELS = ['EMAIL', 'IN_APP', 'SMS', 'WHATSAPP'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

export interface MessageTemplateDefinition {
  key: string;
  channel: MessageChannel;
  locale: string;
  subject?: string;
  bodyText: string;
  bodyHtml?: string;
  /** Variables that the template may reference with {{name}}. */
  variables: string[];
}

export interface ModuleDependency {
  key: string;
  /** Minimum version (semver x.y.z) of the dependency. */
  minVersion?: string;
}

export interface ModuleEvents {
  /** Event names this module publishes. */
  emits: string[];
  /** Event names this module consumes. */
  handles: string[];
}

export interface ModuleManifest {
  /** Lowercase key: letters, digits and dashes, starts with a letter. */
  key: string;
  name: string;
  /** Semantic version x.y.z */
  version: string;
  description: string;
  kind: ModuleKind;
  /** Required when kind is `plugin`. */
  pluginType?: PluginType;
  /** Required modules cannot be disabled. */
  required: boolean;
  enabledByDefault: boolean;
  dependencies: ModuleDependency[];
  permissions: PermissionDefinition[];
  routes: ApiRouteDefinition[];
  ui: UiExtension[];
  /** Setting key prefixes owned by this module. Defaults to [key]. */
  settingsPrefixes?: string[];
  settings: SettingDefinition[];
  /** Database migration folder names owned by this module (Prisma migrations directory). */
  migrations: string[];
  /** Database tables owned by this module. Plugins must prefix their tables with their key. */
  tables: string[];
  events: ModuleEvents;
  messageTemplates: MessageTemplateDefinition[];
}
