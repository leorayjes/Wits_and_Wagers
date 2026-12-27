// Tests for the override check (SPEC N-17).
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compareVersions, evaluate, rangeFloor } from './check-overrides.mjs';

describe('rangeFloor', () => {
  it('finds the lowest version a simple range allows', () => {
    expect(rangeFloor('~8.21.0')).toBe('8.21.0');
    expect(rangeFloor('^8.23.1')).toBe('8.23.1');
    expect(rangeFloor('>=8.0.0 <9')).toBe('8.0.0');
    expect(rangeFloor('8.22.3')).toBe('8.22.3');
  });
});

describe('compareVersions', () => {
  it('orders versions numerically, not as text', () => {
    expect(compareVersions('8.21.0', '8.22.3')).toBeLessThan(0);
    expect(compareVersions('8.23.1', '8.22.3')).toBeGreaterThan(0);
    expect(compareVersions('8.10.0', '8.9.9')).toBeGreaterThan(0);
    expect(compareVersions('8.22.3', '8.22.3')).toBe(0);
  });
});

describe('evaluate', () => {
  const patched = '8.22.3';
  it('is needed while upstream pins a vulnerable range and the override applies', () => {
    expect(evaluate({ declaredRange: '~8.21.0', installedVersion: '8.23.1', patched })).toBe(
      'needed',
    );
  });
  it('flags an override that has stopped applying', () => {
    expect(evaluate({ declaredRange: '~8.21.0', installedVersion: '8.21.3', patched })).toBe(
      'not-applied',
    );
  });
  it('says the override can go once upstream allows a patched version', () => {
    expect(evaluate({ declaredRange: '~8.22.3', installedVersion: '8.22.3', patched })).toBe(
      'removable',
    );
    expect(evaluate({ declaredRange: '^8.23.0', installedVersion: '8.23.1', patched })).toBe(
      'removable',
    );
  });
});

describe('check-overrides on this repository', () => {
  it('passes offline against the installed packages', () => {
    const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-overrides.mjs');
    // Throws if the script exits non-zero, e.g. a package.json override with no entry here.
    expect(() => execFileSync(process.execPath, [script], { encoding: 'utf8' })).not.toThrow();
  });
});
