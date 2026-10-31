import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { validateSettingValue, type SettingDefinition, type SettingValue } from '@rnp/plugin-sdk';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { CryptoService } from '../crypto/crypto.service.js';
import type { Db } from '../database/prisma.js';
import { EventBus } from '../events/event-bus.service.js';
import { ApiError } from '../http/api-error.js';
import type { RequestMeta } from '../http/request-meta.js';
import { ModuleRegistry } from '../modules/module-registry.service.js';
import { PRISMA } from '../tokens.js';

const CACHE_TTL_MS = 5_000;

export interface AdminSettingView {
  key: string;
  label: string;
  description: string | null;
  type: SettingDefinition['type'];
  options: SettingDefinition['options'] | null;
  min: number | null;
  max: number | null;
  pattern: string | null;
  secret: boolean;
  public: boolean;
  group: string;
  order: number;
  /** Current value; always null for secrets. */
  value: SettingValue;
  defaultValue: SettingValue;
  /** For secrets: whether a value is stored. */
  isSet: boolean;
}

export interface AdminSettingsGroup {
  moduleKey: string;
  moduleName: string;
  settings: AdminSettingView[];
}

/**
 * Runtime settings. Definitions (type, default, validation) come from module manifests;
 * values are stored in the `settings` table. Secrets are encrypted at rest and never leave
 * the API. Values are cached per process for a few seconds.
 */
@Injectable()
export class SettingsService {
  private cache: Map<string, { value: SettingValue; isSet: boolean }> | null = null;
  private cacheLoadedAt = 0;

  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly registry: ModuleRegistry,
    private readonly crypto: CryptoService,
    private readonly events: EventBus,
    private readonly audit: AuditService,
  ) {}

  invalidate(): void {
    this.cache = null;
  }

  private async load(): Promise<Map<string, { value: SettingValue; isSet: boolean }>> {
    if (this.cache && Date.now() - this.cacheLoadedAt < CACHE_TTL_MS) return this.cache;
    const rows = await this.db.setting.findMany();
    const map = new Map<string, { value: SettingValue; isSet: boolean }>();
    for (const row of rows) {
      if (row.isSecret) {
        map.set(row.key, {
          value: row.encryptedValue ? this.crypto.decrypt(row.encryptedValue, row.key) : null,
          isSet: Boolean(row.encryptedValue),
        });
      } else {
        map.set(row.key, { value: (row.value ?? null) as SettingValue, isSet: row.value !== null });
      }
    }
    this.cache = map;
    this.cacheLoadedAt = Date.now();
    return map;
  }

  private definition(key: string): SettingDefinition {
    const registered = this.registry.getSetting(key);
    if (!registered) throw new Error(`Unknown setting "${key}"`);
    return registered.definition;
  }

  /** Current value of a setting, or its default when no value is stored. */
  async get<T extends SettingValue = SettingValue>(key: string): Promise<T> {
    const def = this.definition(key);
    const stored = (await this.load()).get(key);
    if (!stored || (stored.value === null && def.default !== null && !def.secret)) {
      return def.default as T;
    }
    return stored.value as T;
  }

  async getString(key: string): Promise<string> {
    const value = await this.get(key);
    return typeof value === 'string' ? value : '';
  }

  async getNumber(key: string): Promise<number> {
    const value = await this.get(key);
    if (typeof value !== 'number') throw new Error(`Setting "${key}" is not a number`);
    return value;
  }

  async getBoolean(key: string): Promise<boolean> {
    return (await this.get(key)) === true;
  }

  /** Public settings of enabled modules, readable without authentication. */
  async getPublic(): Promise<Record<string, SettingValue>> {
    const enabled = await this.registry.enabledKeys();
    const result: Record<string, SettingValue> = {};
    for (const { moduleKey, definition } of this.registry.allSettings()) {
      if (definition.public && !definition.secret && enabled.has(moduleKey)) {
        result[definition.key] = await this.get(definition.key);
      }
    }
    return result;
  }

  async listForAdmin(): Promise<AdminSettingsGroup[]> {
    const stored = await this.load();
    const groups: AdminSettingsGroup[] = [];
    for (const manifest of this.registry.list()) {
      if (manifest.settings.length === 0) continue;
      const settings = manifest.settings
        .map((def): AdminSettingView => {
          const entry = stored.get(def.key);
          return {
            key: def.key,
            label: def.label,
            description: def.description ?? null,
            type: def.type,
            options: def.options ?? null,
            min: def.min ?? null,
            max: def.max ?? null,
            pattern: def.pattern ?? null,
            secret: Boolean(def.secret),
            public: Boolean(def.public),
            group: def.group ?? 'General',
            order: def.order ?? 0,
            value: def.secret ? null : entry && entry.value !== null ? entry.value : def.default,
            defaultValue: def.secret ? null : def.default,
            isSet: Boolean(entry?.isSet),
          };
        })
        .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
      groups.push({ moduleKey: manifest.key, moduleName: manifest.name, settings });
    }
    return groups;
  }

  /**
   * Validates and stores several settings at once. For secrets, null clears the value and a
   * string replaces it. Every change is audited (secret values are never written to the log).
   */
  async update(
    values: Record<string, unknown>,
    actorUserId: string | null,
    meta: Partial<RequestMeta> = {},
  ): Promise<void> {
    const keys = Object.keys(values);
    if (keys.length === 0) return;
    const errors: string[] = [];
    for (const key of keys) {
      const registered = this.registry.getSetting(key);
      if (!registered) {
        errors.push(`Unknown setting "${key}"`);
        continue;
      }
      const error = validateSettingValue(registered.definition, values[key]);
      if (error) errors.push(error);
    }
    if (errors.length > 0) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'SETTINGS_INVALID', 'Some settings are invalid', {
        errors,
      });
    }

    const auditValues: Record<string, unknown> = {};
    await this.db.$transaction(async (tx) => {
      for (const key of keys) {
        const { moduleKey, definition } = this.registry.getSetting(key)!;
        const value = values[key] as SettingValue;
        const secret = Boolean(definition.secret);
        const data = secret
          ? {
              value: Prisma.DbNull,
              encryptedValue: value === null ? null : this.crypto.encrypt(String(value), key),
            }
          : {
              value: value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue),
              encryptedValue: null,
            };
        await tx.setting.upsert({
          where: { key },
          create: { key, moduleKey, isSecret: secret, updatedById: actorUserId, ...data },
          update: {
            moduleKey,
            isSecret: secret,
            updatedById: actorUserId,
            deletedAt: null,
            ...data,
          },
        });
        auditValues[key] = secret ? (value === null ? '[cleared]' : '[updated]') : value;
      }
      await this.audit.record(
        {
          actorUserId,
          action: 'settings.updated',
          entityType: 'setting',
          metadata: { values: auditValues },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      await this.events.publish(tx, 'settings.changed', { keys }, { actorUserId });
    });
    this.invalidate();
  }
}
