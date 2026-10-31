'use client';

import { useState } from 'react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select } from './ui/select';
import { Switch } from './ui/switch';
import { Textarea } from './ui/textarea';
import { KEEP_SECRET, type DraftValue } from '@/lib/settings-draft';
import type { AdminSetting, SettingValue } from '@/lib/types';

interface SettingFieldProps {
  setting: AdminSetting;
  value: DraftValue;
  onChange: (value: DraftValue) => void;
  disabled?: boolean;
}

/** One form control generated from a setting definition (type, options, min/max, secret). */
export function SettingField({ setting, value, onChange, disabled }: SettingFieldProps) {
  const id = `setting-${setting.key}`;
  const [jsonText, setJsonText] = useState(() =>
    setting.type === 'json' ? JSON.stringify(value === KEEP_SECRET ? null : value, null, 2) : '',
  );
  const [jsonError, setJsonError] = useState<string | null>(null);

  const help = (
    <>
      {setting.description ? <p className="text-sm text-muted">{setting.description}</p> : null}
      <p className="text-xs text-muted">
        <code>{setting.key}</code>
        {setting.public ? ', visible to everyone' : ''}
      </p>
    </>
  );

  if (setting.type === 'boolean') {
    return (
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <Label htmlFor={id}>{setting.label}</Label>
          {help}
        </div>
        <Switch
          id={id}
          checked={value === true}
          disabled={disabled}
          onCheckedChange={(checked) => onChange(checked)}
        />
      </div>
    );
  }

  if (setting.secret) {
    const replacing = value !== KEEP_SECRET;
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>{setting.label}</Label>
        <p className="text-sm">
          {replacing
            ? value === null
              ? 'Will be cleared when you save.'
              : 'Will be replaced when you save.'
            : setting.isSet
              ? 'A value is stored. It is never shown.'
              : 'Not set.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Input
            id={id}
            type="password"
            autoComplete="new-password"
            placeholder={setting.isSet ? 'Enter a new value to replace it' : 'Enter a value'}
            className="max-w-md"
            disabled={disabled}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value === '' ? KEEP_SECRET : e.target.value)}
          />
          {setting.isSet ? (
            <Button
              variant="outline"
              size="sm"
              className="h-10"
              disabled={disabled}
              onClick={() => onChange(null)}
            >
              Clear
            </Button>
          ) : null}
        </div>
        {help}
      </div>
    );
  }

  let control;
  switch (setting.type) {
    case 'enum':
      control = (
        <Select
          id={id}
          disabled={disabled}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        >
          {(setting.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      );
      break;
    case 'integer':
    case 'number':
      control = (
        <Input
          id={id}
          type="number"
          className="max-w-[12rem]"
          disabled={disabled}
          min={setting.min ?? undefined}
          max={setting.max ?? undefined}
          step={setting.type === 'integer' ? 1 : 'any'}
          value={value === null || value === undefined ? '' : String(value)}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      );
      break;
    case 'text':
      control = (
        <Textarea
          id={id}
          disabled={disabled}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      );
      break;
    case 'json':
      control = (
        <>
          <Textarea
            id={id}
            className="font-mono text-sm"
            disabled={disabled}
            value={jsonText}
            aria-invalid={Boolean(jsonError) || undefined}
            onChange={(e) => {
              setJsonText(e.target.value);
              try {
                onChange(JSON.parse(e.target.value) as SettingValue);
                setJsonError(null);
              } catch {
                setJsonError('Not valid JSON yet.');
              }
            }}
          />
          {jsonError ? <p className="text-sm text-danger">{jsonError}</p> : null}
        </>
      );
      break;
    default:
      control = (
        <Input
          id={id}
          type={setting.type === 'email' ? 'email' : setting.type === 'url' ? 'url' : 'text'}
          disabled={disabled}
          minLength={setting.min ?? undefined}
          maxLength={setting.max ?? undefined}
          pattern={setting.pattern ?? undefined}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{setting.label}</Label>
      {control}
      {help}
    </div>
  );
}
