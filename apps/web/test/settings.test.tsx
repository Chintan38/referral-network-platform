import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { SettingField } from '@/components/settings-field';
import { changedValues, initialDraft, KEEP_SECRET, type DraftValue } from '@/lib/settings-draft';
import type { AdminSetting, AdminSettingsGroup } from '@/lib/types';

function setting(overrides: Partial<AdminSetting>): AdminSetting {
  return {
    key: 'platform.name',
    label: 'Platform name',
    description: null,
    type: 'string',
    options: null,
    min: null,
    max: null,
    pattern: null,
    secret: false,
    public: false,
    group: 'General',
    order: 0,
    value: 'Old',
    defaultValue: 'Old',
    isSet: true,
    ...overrides,
  };
}

const group: AdminSettingsGroup = {
  moduleKey: 'core',
  moduleName: 'Core',
  settings: [
    setting({}),
    setting({
      key: 'email.resend_api_key',
      label: 'Resend API key',
      secret: true,
      value: null,
      isSet: true,
    }),
    setting({ key: 'auth.otp_ttl_minutes', label: 'Code validity', type: 'integer', value: 10 }),
  ],
};

describe('changedValues', () => {
  it('sends only changed values and leaves untouched secrets out', () => {
    const draft = initialDraft([group]);
    expect(draft['email.resend_api_key']).toBe(KEEP_SECRET);
    expect(changedValues([group], draft)).toEqual({});

    draft['platform.name'] = 'New';
    draft['auth.otp_ttl_minutes'] = 10;
    expect(changedValues([group], draft)).toEqual({ 'platform.name': 'New' });

    draft['email.resend_api_key'] = null;
    expect(changedValues([group], draft)).toEqual({
      'platform.name': 'New',
      'email.resend_api_key': null,
    });
  });
});

function Harness({ initial }: { initial: AdminSetting }) {
  const [value, setValue] = useState<DraftValue>(initial.secret ? KEEP_SECRET : initial.value);
  return (
    <>
      <SettingField setting={initial} value={value} onChange={setValue} />
      <output data-testid="value">{value === KEEP_SECRET ? 'KEEP' : JSON.stringify(value)}</output>
    </>
  );
}

describe('SettingField', () => {
  it('renders enum settings as a select', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        initial={setting({
          key: 'email.provider',
          label: 'Email provider',
          type: 'enum',
          value: 'log',
          options: [
            { value: 'smtp', label: 'SMTP' },
            { value: 'log', label: 'Log only' },
          ],
        })}
      />,
    );
    await user.selectOptions(screen.getByLabelText('Email provider'), 'smtp');
    expect(screen.getByTestId('value')).toHaveTextContent('"smtp"');
  });

  it('never shows stored secrets and can clear them', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        initial={setting({
          key: 'email.smtp_password',
          label: 'SMTP password',
          secret: true,
          value: null,
          isSet: true,
        })}
      />,
    );
    expect(screen.getByText('A value is stored. It is never shown.')).toBeInTheDocument();
    expect(screen.getByLabelText('SMTP password')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('Will be cleared when you save.')).toBeInTheDocument();
    expect(screen.getByTestId('value')).toHaveTextContent('null');
  });

  it('converts numbers', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        initial={setting({
          key: 'auth.otp_ttl_minutes',
          label: 'Code validity',
          type: 'integer',
          value: 10,
        })}
      />,
    );
    const input = screen.getByLabelText('Code validity');
    await user.clear(input);
    await user.type(input, '15');
    expect(screen.getByTestId('value')).toHaveTextContent('15');
  });
});
