import { describe, expect, it } from 'vitest';
import { readSidebarCollapsed, sidebarCollapsedKey, writeSidebarCollapsed } from './sidebar-prefs';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };
const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };

describe('sidebar-prefs', () => {
  it('bolak-balik per pengguna, kunci terpisah dari geometri', () => {
    const s = mem();
    writeSidebarCollapsed('a', true, s);
    expect(readSidebarCollapsed('a', s)).toBe(true);
    expect(readSidebarCollapsed('b', s)).toBe(false);
    writeSidebarCollapsed('a', false, s);
    expect(readSidebarCollapsed('a', s)).toBe(false);
    expect(sidebarCollapsedKey('a')).not.toMatch(/geometry/);
  });
  it('aman bila storage tak ada, melempar, atau isinya rusak', () => {
    expect(readSidebarCollapsed('a', null)).toBe(false);
    expect(() => writeSidebarCollapsed('a', true, null)).not.toThrow();
    expect(readSidebarCollapsed('a', broken)).toBe(false);
    expect(() => writeSidebarCollapsed('a', true, broken)).not.toThrow();
    const s = mem(); s.m.set(sidebarCollapsedKey('a'), '{rusak'); expect(readSidebarCollapsed('a', s)).toBe(false);
    expect(readSidebarCollapsed('', s)).toBe(false);
  });
});
