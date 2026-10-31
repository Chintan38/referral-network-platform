import fs from 'node:fs';
import path from 'node:path';
import { config } from 'dotenv';

/**
 * Loads .env from the current directory or the repository root when present.
 * Existing environment variables (Docker, CI) always win.
 */
export function loadDotenv(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      config({ path: file, quiet: true });
      return;
    }
  }
}
