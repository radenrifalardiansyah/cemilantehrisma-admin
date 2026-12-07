import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SIDEBAR_COMPACT_PX, SIDEBAR_FULL_PX } from './WindowSidebar';

const css = readFileSync(join(__dirname, 'desktop.css'), 'utf8');
const sbw = (selectorPart: string) => [...css.matchAll(/^([^{\n]*data-chrome="sidebar"[^{\n]*)\{\s*--dsk-sbw:\s*(\d+)px/gm)].filter(m => m[1].includes(selectorPart)).map(m => Number(m[2]));

describe('desktop.css vs sidebarModeFor: lebar sidebar sama dengan konstanta yang dipakai menghitung sisa isi', () => {
  it('lebar mode ringkas di semua skin = SIDEBAR_COMPACT_PX (kalau tidak, isi bisa lebih sempit dari minimum tab)', () => {
    const compact = sbw('data-sb="compact"');
    expect(compact.length).toBeGreaterThan(0);
    for (const px of compact) expect(px).toBe(SIDEBAR_COMPACT_PX);
  });
  it('lebar mode penuh = SIDEBAR_FULL_PX', () => {
    const base = [...css.matchAll(/^\.dsk-win\[data-chrome="sidebar"\]\s*\{\s*--dsk-sbw:\s*(\d+)px/gm)].map(m => Number(m[1]));
    expect(base).toEqual([SIDEBAR_FULL_PX]);
  });
});
