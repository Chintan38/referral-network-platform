import { Inject, Injectable } from '@nestjs/common';
import {
  compareSemver,
  type ModuleManifest,
  type PermissionDefinition,
  type SettingDefinition,
} from '@rnp/plugin-sdk';
import type { Db } from '../database/prisma.js';
import { PRISMA } from '../tokens.js';

const STATE_TTL_MS = 5_000;

export interface RegisteredSetting {
  moduleKey: string;
  definition: SettingDefinition;
}

export interface RegisteredPermission {
  moduleKey: string;
  definition: PermissionDefinition;
}

/**
 * In-memory registry of module manifests plus the enabled/disabled state stored in the
 * `modules` table. Modules register themselves in their constructor; the platform bootstrap
 * then syncs the registry into the database.
 */
@Injectable()
export class ModuleRegistry {
  private readonly manifests = new Map<string, Readonly<ModuleManifest>>();
  private readonly settings = new Map<string, RegisteredSetting>();
  private readonly permissions = new Map<string, RegisteredPermission>();
  private enabledFlags = new Map<string, boolean>();
  private stateLoadedAt = 0;

  constructor(@Inject(PRISMA) private readonly db: Db) {}

  register(manifest: Readonly<ModuleManifest>): void {
    if (this.manifests.has(manifest.key)) {
      throw new Error(`Module "${manifest.key}" is already registered`);
    }
    for (const permission of manifest.permissions) {
      const existing = this.permissions.get(permission.key);
      if (existing) {
        throw new Error(
          `Permission "${permission.key}" of "${manifest.key}" is already declared by "${existing.moduleKey}"`,
        );
      }
    }
    for (const setting of manifest.settings) {
      const existing = this.settings.get(setting.key);
      if (existing) {
        throw new Error(
          `Setting "${setting.key}" of "${manifest.key}" is already declared by "${existing.moduleKey}"`,
        );
      }
    }
    this.manifests.set(manifest.key, manifest);
    for (const definition of manifest.permissions) {
      this.permissions.set(definition.key, { moduleKey: manifest.key, definition });
    }
    for (const definition of manifest.settings) {
      this.settings.set(definition.key, { moduleKey: manifest.key, definition });
    }
  }

  /** Problems with module dependencies (missing modules or versions too old). */
  dependencyProblems(): string[] {
    const problems: string[] = [];
    for (const manifest of this.manifests.values()) {
      for (const dep of manifest.dependencies) {
        const target = this.manifests.get(dep.key);
        if (!target) {
          problems.push(`"${manifest.key}" depends on missing module "${dep.key}"`);
        } else if (dep.minVersion && compareSemver(target.version, dep.minVersion) < 0) {
          problems.push(
            `"${manifest.key}" needs "${dep.key}" >= ${dep.minVersion}, found ${target.version}`,
          );
        }
      }
    }
    return problems;
  }

  list(): Readonly<ModuleManifest>[] {
    return [...this.manifests.values()].sort((a, b) => {
      if (a.kind === 'core' && b.kind !== 'core') return -1;
      if (b.kind === 'core' && a.kind !== 'core') return 1;
      return a.key.localeCompare(b.key);
    });
  }

  get(key: string): Readonly<ModuleManifest> | undefined {
    return this.manifests.get(key);
  }

  getSetting(key: string): RegisteredSetting | undefined {
    return this.settings.get(key);
  }

  allSettings(): RegisteredSetting[] {
    return [...this.settings.values()];
  }

  allPermissions(): RegisteredPermission[] {
    return [...this.permissions.values()];
  }

  /** Forces the enabled state to be re-read from the database on next access. */
  invalidate(): void {
    this.stateLoadedAt = 0;
  }

  private async ensureState(): Promise<void> {
    if (Date.now() - this.stateLoadedAt < STATE_TTL_MS) return;
    const rows = await this.db.systemModule.findMany({ select: { key: true, enabled: true } });
    this.enabledFlags = new Map(rows.map((row) => [row.key, row.enabled]));
    this.stateLoadedAt = Date.now();
  }

  /** Raw flag stored for the module (ignores dependencies). */
  async isFlaggedEnabled(key: string): Promise<boolean> {
    await this.ensureState();
    const manifest = this.manifests.get(key);
    if (!manifest) return false;
    if (manifest.required) return true;
    return this.enabledFlags.get(key) ?? manifest.enabledByDefault;
  }

  /** Effective state: the module and all its dependencies are enabled. */
  async isEnabled(key: string, visiting = new Set<string>()): Promise<boolean> {
    const manifest = this.manifests.get(key);
    if (!manifest || visiting.has(key)) return false;
    if (!(await this.isFlaggedEnabled(key))) return false;
    visiting.add(key);
    for (const dep of manifest.dependencies) {
      if (!(await this.isEnabled(dep.key, visiting))) return false;
    }
    visiting.delete(key);
    return true;
  }

  async enabledKeys(): Promise<Set<string>> {
    const result = new Set<string>();
    for (const key of this.manifests.keys()) {
      if (await this.isEnabled(key)) result.add(key);
    }
    return result;
  }
}
