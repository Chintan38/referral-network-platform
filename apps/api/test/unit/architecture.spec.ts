import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(import.meta.dirname, '../../src');
const MODULES = path.join(SRC, 'modules');
const CORE = path.join(SRC, 'core');
const CORE_INDEX = path.join(CORE, 'index.ts');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

function relativeImports(file: string): string[] {
  const source = fs.readFileSync(file, 'utf8');
  const pattern = /(?:from\s+|import\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g;
  return [...source.matchAll(pattern)].map((m) =>
    path.resolve(path.dirname(file), m[1]!.replace(/\.js$/, '.ts')),
  );
}

function moduleOf(file: string): string | null {
  const rel = path.relative(MODULES, file);
  if (rel.startsWith('..')) return null;
  const first = rel.split(path.sep)[0];
  return first && first !== 'index.ts' ? first : null;
}

describe('module boundaries', () => {
  it('modules import only their own files and the public core interface', () => {
    const violations: string[] = [];
    for (const file of walk(MODULES)) {
      const owner = moduleOf(file);
      if (!owner) continue;
      for (const target of relativeImports(file)) {
        const targetModule = moduleOf(target);
        if (targetModule && targetModule !== owner) {
          violations.push(`${path.relative(SRC, file)} imports module "${targetModule}"`);
        }
        if (target.startsWith(CORE + path.sep) && target !== CORE_INDEX) {
          violations.push(
            `${path.relative(SRC, file)} imports core internals ${path.relative(SRC, target)}`,
          );
        }
        if (target.startsWith(path.join(SRC, 'generated'))) {
          violations.push(`${path.relative(SRC, file)} imports the database client directly`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('contracts are interfaces only and import no module or core code', () => {
    const contracts = path.join(SRC, 'contracts');
    const violations = walk(contracts)
      .flatMap((file) => relativeImports(file).map((target) => ({ file, target })))
      .map(({ file, target }) => `${path.relative(SRC, file)} -> ${path.relative(SRC, target)}`);
    expect(violations).toEqual([]);
  });

  it('the core never imports feature modules', () => {
    const violations = walk(CORE)
      .flatMap((file) => relativeImports(file).map((target) => ({ file, target })))
      .filter(({ target }) => target.startsWith(MODULES + path.sep))
      .map(({ file, target }) => `${path.relative(SRC, file)} -> ${path.relative(SRC, target)}`);
    expect(violations).toEqual([]);
  });
});
