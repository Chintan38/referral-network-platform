import { describe, expect, it } from 'vitest';
import { describeDevice, formatRelative } from '@/lib/utils';

describe('utils', () => {
  it('describes devices from user agents', () => {
    expect(
      describeDevice(
        'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
      ),
    ).toBe('Chrome on Android');
    expect(
      describeDevice(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Safari/604.1',
      ),
    ).toBe('Safari on iOS');
    expect(describeDevice(null)).toBe('Unknown device');
  });

  it('formats relative times', () => {
    const now = new Date('2026-10-27T12:00:00Z');
    expect(formatRelative(new Date('2026-10-27T11:59:30Z'), now)).toBe('just now');
    expect(formatRelative(new Date('2026-10-27T11:45:00Z'), now)).toBe('15 min ago');
    expect(formatRelative(new Date('2026-10-27T09:00:00Z'), now)).toBe('3 h ago');
  });
});
