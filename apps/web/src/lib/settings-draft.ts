import type { AdminSettingsGroup, SettingValue } from './types';

/** Sentinel for "leave this secret unchanged". */
export const KEEP_SECRET = Symbol('keep-secret');
export type DraftValue = SettingValue | typeof KEEP_SECRET;

export function initialDraft(groups: AdminSettingsGroup[]): Record<string, DraftValue> {
  const draft: Record<string, DraftValue> = {};
  for (const group of groups) {
    for (const setting of group.settings)
      draft[setting.key] = setting.secret ? KEEP_SECRET : setting.value;
  }
  return draft;
}

/** Only the values that differ from what is stored. Secrets are sent only when replaced or cleared. */
export function changedValues(
  groups: AdminSettingsGroup[],
  draft: Record<string, DraftValue>,
): Record<string, SettingValue> {
  const changes: Record<string, SettingValue> = {};
  for (const group of groups) {
    for (const setting of group.settings) {
      const value = draft[setting.key];
      if (value === undefined || value === KEEP_SECRET) continue;
      if (setting.secret || JSON.stringify(value) !== JSON.stringify(setting.value))
        changes[setting.key] = value;
    }
  }
  return changes;
}
