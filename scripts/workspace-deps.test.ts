import { describe, expect, it } from 'vitest';
import { findViolations, type Workspace } from './workspace-deps.ts';

const shared: Workspace = {
  name: '@allotr/shared',
  kind: 'package',
  dependencies: [],
};
const core: Workspace = {
  name: '@allotr/core',
  kind: 'package',
  dependencies: ['@allotr/shared'],
};
const store: Workspace = {
  name: '@allotr/store',
  kind: 'package',
  dependencies: ['@allotr/core', '@allotr/shared'],
};
const plugin: Workspace = {
  name: '@allotr/obsidian',
  kind: 'app',
  dependencies: ['@allotr/store', '@allotr/core', '@allotr/shared', 'hono'],
};
const valid = [shared, core, store, plugin];

describe('findViolations', () => {
  it('accepts the documented direction', () => {
    expect(findViolations(valid)).toEqual([]);
  });

  it('rejects a package depending upward', () => {
    const upward = { ...core, dependencies: ['@allotr/store'] };
    expect(findViolations([shared, upward, store])).toEqual([
      '@allotr/core must not depend on @allotr/store; allowed: @allotr/shared',
    ]);
  });

  it('keeps the parser apart from the ledger', () => {
    const parser: Workspace = {
      name: '@allotr/parser',
      kind: 'package',
      dependencies: ['@allotr/shared'],
    };
    expect(findViolations([...valid, parser])).toEqual([]);
    const reading = { ...parser, dependencies: ['@allotr/store'] };
    expect(findViolations([...valid, reading])).toEqual([
      '@allotr/parser must not depend on @allotr/store; allowed: @allotr/shared',
    ]);
  });

  it('rejects shared depending on anything in the workspace', () => {
    const coupled = { ...shared, dependencies: ['@allotr/core'] };
    expect(findViolations([coupled, core])).toEqual([
      '@allotr/shared must not depend on @allotr/core; allowed: none',
    ]);
  });

  it('rejects a package depending on an app', () => {
    const coupled = { ...store, dependencies: ['@allotr/obsidian'] };
    expect(findViolations([shared, core, coupled, plugin])).toContain(
      '@allotr/store must not depend on app @allotr/obsidian',
    );
  });

  it('rejects an app depending on another app', () => {
    const other: Workspace = {
      name: '@allotr/other',
      kind: 'app',
      dependencies: ['@allotr/obsidian'],
    };
    expect(findViolations([...valid, other])).toEqual([
      '@allotr/other must not depend on app @allotr/obsidian',
    ]);
  });

  it('rejects a package missing from the dependency map', () => {
    const unknown: Workspace = {
      name: '@allotr/extra',
      kind: 'package',
      dependencies: [],
    };
    expect(findViolations([...valid, unknown])).toEqual([
      '@allotr/extra is not in the allowed dependency map in scripts/workspace-deps.ts',
    ]);
  });
});
