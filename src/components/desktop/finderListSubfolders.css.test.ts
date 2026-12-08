import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Anggaran lebar kolom untuk daftar Finder di SUBFOLDER tab (titip-jual, stall-own), yang tidak dipindai finderList.css.test.ts (hanya *Tab.tsx).
// DataList menambah kolom pilih 24px di depan dan kolom aksi (actionsWidth, bawaan 96px) di belakang bila ada actions/renderDetail.
const css = readFileSync(join(__dirname, 'desktop.css'), 'utf8');
const base = css.match(/^\.dsk-win\[data-chrome="sidebar"\] \.fl-head, \.dsk-win\[data-chrome="sidebar"\] \.fl-row \{([^}]*)\}/m)![1];
const GAP = Number(base.match(/column-gap:\s*(\d+)px/)![1]);
const PAD = Number(base.match(/padding:\s*0\s+(\d+)px/)![1]);
const tabsDir = join(__dirname, '..', 'tabs');
const files = ['titip-jual', 'stall-own'].flatMap(d => readdirSync(join(tabsDir, d)).filter(f => /(Section|WalletOverview)\.tsx$/.test(f)).map(f => join(d, f)));

interface Col { key: string; min: number; hide?: string }
const minOf = (w: string) => Number((w.match(/minmax\((\d+)px/) ?? w.match(/^(\d+)px$/))?.[1] ?? NaN);
function parse(src: string): Col[] | null {
  const at = src.indexOf('finder={{');
  if (at < 0) return null;
  const end = src.indexOf('\n        }}', at);
  const block = src.slice(at, end);
  const cols: Col[] = [{ key: 'sel', min: 24 }];
  for (const m of block.matchAll(/\{ key: '(\w+)'[^\n]*?width: '([^']+)'(?:[^\n]*?hideBelow: '(\w+)')?/g)) cols.push({ key: m[1], min: minOf(m[2]), hide: m[3] });
  if (/\n\s+actions=\{/.test(src) || /\n\s+renderDetail=\{/.test(src)) cols.push({ key: 'act', min: minOf(block.match(/actionsWidth: '([^']+)'/)?.[1] ?? '96px') });
  return cols;
}
const need = (cols: Col[], mode: 'md' | 'lg' | 'full') => {
  const vis = cols.filter(c => !(mode === 'md' && c.hide) && !(mode === 'lg' && c.hide === 'lg'));
  return vis.reduce((s, c) => s + c.min, 0) + GAP * (vis.length - 1) + PAD * 2;
};

describe('FinderList di subfolder tab: anggaran lebar kolom (sel 24px + kolom section + aksi)', () => {
  const found = files.map(f => [f, parse(readFileSync(join(tabsDir, f), 'utf8'))] as const).filter(([, c]) => c);
  it('mendeteksi semua section ber-finder (Titip Jual 8 + Lapak Sendiri 2)', () => {
    expect(found.map(([f]) => f.replace(/^.*\//, '')).sort()).toEqual(['AdjustmentsSection.tsx', 'ConsignorsSection.tsx', 'JournalSection.tsx', 'ProductsSection.tsx', 'ReceiptsSection.tsx', 'SettlementsSection.tsx', 'SettlementsSection.tsx', 'ShipmentsSection.tsx', 'StallsSection.tsx', 'WalletOverview.tsx']);
  });
  for (const [f, cols] of found) {
    for (const [mode, w] of [['md', 560], ['lg', 561], ['full', 761]] as const) {
      it(`${f} (${cols!.length} kolom), set ${mode}: muat di ${w}px`, () => {
        expect(cols!.every(c => Number.isFinite(c.min))).toBe(true);
        expect(need(cols!, mode)).toBeLessThanOrEqual(w);
      });
    }
  }
});
