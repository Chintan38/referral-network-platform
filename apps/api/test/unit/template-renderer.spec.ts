import { describe, expect, it } from 'vitest';
import {
  escapeHtml,
  renderTemplate,
  toHeaderSafe,
} from '../../src/core/notifications/template-renderer.js';

describe('renderTemplate', () => {
  it('substitutes variables in text mode without escaping', () => {
    expect(renderTemplate('Hi {{ name }}, code {{code}}', { name: 'A&B', code: 42 }, 'text')).toBe(
      'Hi A&B, code 42',
    );
  });

  it('escapes {{var}} and keeps {{{var}}} raw in HTML mode', () => {
    expect(
      renderTemplate(
        '<p>{{name}}</p>{{{link}}}',
        { name: '<b>x</b>', link: '<a href="/">go</a>' },
        'html',
      ),
    ).toBe('<p>&lt;b&gt;x&lt;/b&gt;</p><a href="/">go</a>');
  });

  it('renders unknown variables as empty strings', () => {
    expect(renderTemplate('[{{missing}}]', {}, 'text')).toBe('[]');
  });

  it('escapes all HTML special characters', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });

  it('removes line breaks from header values', () => {
    expect(toHeaderSafe('Hello\r\nBcc: victim@example.com')).toBe('Hello Bcc: victim@example.com');
  });
});
