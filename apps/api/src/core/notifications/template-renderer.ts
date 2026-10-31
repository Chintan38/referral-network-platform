const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

export type TemplateVariables = Record<string, string | number | boolean | null | undefined>;

/**
 * Replaces {{name}} and {{{name}}} placeholders.
 * In HTML mode {{name}} is escaped and {{{name}}} is inserted raw; in text mode both are raw.
 * Unknown variables render as an empty string.
 */
export function renderTemplate(
  template: string,
  variables: TemplateVariables,
  mode: 'text' | 'html',
): string {
  return template
    .replace(/\{\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}\}/g, (_m, name: string) =>
      String(variables[name] ?? ''),
    )
    .replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_m, name: string) => {
      const value = String(variables[name] ?? '');
      return mode === 'html' ? escapeHtml(value) : value;
    });
}

/** Removes characters that could inject extra email headers. */
export function toHeaderSafe(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}
