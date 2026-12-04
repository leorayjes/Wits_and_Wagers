// Tests for the lockfile check (SPEC N-18).
import { describe, expect, it } from 'vitest';
import { missingOptionalPackages } from './check-lockfile.mjs';

const lock = (packages) => ({ lockfileVersion: 3, packages });

describe('missingOptionalPackages', () => {
  it('accepts a lockfile that lists every optional platform package', () => {
    expect(
      missingOptionalPackages(
        lock({
          '': { name: 'root' },
          'node_modules/esbuild': {
            optionalDependencies: {
              '@esbuild/linux-x64': '0.28.2',
              '@esbuild/win32-x64': '0.28.2',
            },
          },
          'node_modules/@esbuild/linux-x64': { optional: true },
          'node_modules/@esbuild/win32-x64': { optional: true },
        }),
      ),
    ).toEqual([]);
  });

  it('accepts optional packages nested under their parent', () => {
    expect(
      missingOptionalPackages(
        lock({
          'node_modules/vite/node_modules/esbuild': {
            optionalDependencies: { '@esbuild/linux-x64': '0.25.0' },
          },
          'node_modules/vite/node_modules/esbuild/node_modules/@esbuild/linux-x64': {},
        }),
      ),
    ).toEqual([]);
  });

  it('reports the packages an older npm dropped (npm/cli#4828)', () => {
    expect(
      missingOptionalPackages(
        lock({
          'node_modules/esbuild': {
            optionalDependencies: {
              '@esbuild/linux-x64': '0.28.2',
              '@esbuild/win32-x64': '0.28.2',
            },
          },
          'node_modules/@esbuild/win32-x64': { optional: true },
        }),
      ),
    ).toEqual(['esbuild -> @esbuild/linux-x64']);
  });
});
