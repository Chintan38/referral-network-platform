/** API response shapes used by the web app (Phase 1). */

export type UserStatus = 'ACTIVE' | 'PENDING_APPROVAL' | 'BLOCKED';

export interface Profile {
  fullName: string | null;
  locale: string;
  timezone: string;
  designation: string | null;
  cityId: string | null;
  bio: string | null;
  phone: string | null;
  languages: string[];
  leaderboardOptOut: boolean;
  emailNotifications: boolean;
  photoFileId: string | null;
  /** Set when an admin verified the member. */
  verifiedAt?: string | null;
}

export interface RoleGrant {
  key: string;
  scopeType: string;
  scopeId: string;
}

export interface Me {
  id: string;
  email: string;
  status: UserStatus;
  emailVerifiedAt: string | null;
  createdAt: string;
  profile: Profile | null;
  roles: RoleGrant[];
  permissions: string[];
}

export type ExtensionSlot =
  | 'menu'
  | 'dashboardWidget'
  | 'profileTab'
  | 'cardSection'
  | 'adminPage'
  | 'superAdminPage'
  | 'settingsPage';

export interface UiExtension {
  id: string;
  moduleKey: string;
  slot: ExtensionSlot;
  label: string;
  href?: string;
  icon?: string;
  permission?: string;
  order?: number;
  component?: string;
  size?: 'sm' | 'md' | 'lg' | 'full';
}

export interface UiExtensions {
  slots: Record<ExtensionSlot, UiExtension[]>;
}

export interface VerifyResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  isNewUser: boolean;
  user: Me;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface AdminUser {
  id: string;
  email: string;
  status: UserStatus;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  profile: Profile | null;
  userRoles: Array<{
    scopeType: string;
    scopeId: string;
    createdAt: string;
    role: { key: string; name: string };
  }>;
}

export type SettingType =
  'string' | 'text' | 'email' | 'url' | 'integer' | 'number' | 'boolean' | 'enum' | 'json';
export type SettingValue =
  string | number | boolean | null | SettingValue[] | { [key: string]: SettingValue };

export interface AdminSetting {
  key: string;
  label: string;
  description: string | null;
  type: SettingType;
  options: Array<{ value: string; label: string }> | null;
  min: number | null;
  max: number | null;
  pattern: string | null;
  secret: boolean;
  public: boolean;
  group: string;
  order: number;
  value: SettingValue;
  defaultValue: SettingValue;
  isSet: boolean;
}

export interface AdminSettingsGroup {
  moduleKey: string;
  moduleName: string;
  settings: AdminSetting[];
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  data: { href?: string } & Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export interface SessionItem {
  id: string;
  current: boolean;
  ip: string | null;
  userAgent: string | null;
  signedInAt: string | null;
  lastUsedAt: string | null;
  expiresAt: string;
}

export interface RoleItem {
  id: string;
  key: string;
  name: string;
  description: string;
  isSystem: boolean;
  locked: boolean;
  memberCount: number;
  permissions: string[];
}

export interface PermissionItem {
  key: string;
  description: string;
  moduleKey: string;
}

export interface ModuleItem {
  key: string;
  name: string;
  version: string;
  description: string;
  kind: 'core' | 'module' | 'plugin';
  pluginType: string | null;
  required: boolean;
  enabled: boolean;
  active: boolean;
  inactiveReason: string | null;
  dependencies: Array<{ key: string; minVersion?: string }>;
  dependents: string[];
  permissions: string[];
  routes: number;
  settings: number;
  migrations: string[];
  tables: string[];
}

export interface MessageTemplateItem {
  id: string;
  key: string;
  channel: string;
  locale: string;
  moduleKey: string;
  subject: string | null;
  bodyText: string;
  bodyHtml: string | null;
  variables: string[];
  isCustomized: boolean;
  updatedAt: string;
}

export interface AuditItem {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
  actor: { id: string; email: string } | null;
}

export interface ConsumptionItem {
  id: string;
  consumer: string;
  status: 'PENDING' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED';
  attempts: number;
  lastError: string | null;
  updatedAt: string;
  event: {
    name: string;
    occurredAt: string;
    aggregateType: string | null;
    aggregateId: string | null;
  };
}
