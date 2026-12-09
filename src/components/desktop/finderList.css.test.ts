import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Daftar Finder/Explorer (.fl-*): memeriksa CSS bersama di desktop.css terhadap definisi kolom di tiap tab.
// jsdom tidak mengevaluasi container query/spesifisitas, jadi tes ini membaca teks CSS dan sumber tab secara statis.
const css = readFileSync(join(__dirname, 'desktop.css'), 'utf8');
const tabsDir = join(__dirname, '..', 'tabs');

const wideBlock = (() => {
  const m = css.match(/@container fl \(min-width: 900px\) \{([\s\S]*?)\n\}/);
  return m ? m[1] : '';
})();

const baseRule = () => {
  const re = new RegExp(`^\\.dsk-win\\[data-chrome="sidebar"\\] \\.fl-head, \\.dsk-win\\[data-chrome="sidebar"\\] \\.fl-row \\{([^}]*)\\}`, 'm');
  const m = css.match(re);
  return m ? m[1] : '';
};

describe('desktop.css: padding/jarak lega hanya di daftar lebar (>=900px)', () => {
  it('blok @container fl (min-width: 900px) ada dan selektornya cukup kuat menimpa aturan dasar (0,3,0)', () => {
    expect(wideBlock).not.toBe('');
    const decls = [...wideBlock.matchAll(/([^{}]+)\{([^}]*)\}/g)];
    expect(decls.length).toBeGreaterThan(0);
    for (const [, selector, body] of decls) {
      const strong = selector.includes('data-chrome="sidebar"');
      const important = body.includes('!important');
      expect({ selector: selector.trim(), menang: strong || important }).toEqual({ selector: selector.trim(), menang: true });
    }
  });
});

describe('desktop.css: garis pemisah baris vs detail yang dibuka (.fl-detail)', () => {
  it('baris yang diikuti .fl-detail tidak menumpuk border-bottom baris + border-top detail (garis ganda 2px)', () => {
    const detailTop = /\.fl-detail\s*\{[^}]*border-top:\s*1px/.test(css);
    const rowBottom = /\.fl-row\s*\{[^}]*border-bottom:\s*1px/.test(css);
    expect(detailTop && rowBottom).toBe(true);   // prasyarat: kedua garis memang ada
    const neutralised = /\.fl-row:has\(\+\s*\.fl-detail\)\s*\{[^}]*border-bottom:\s*0/.test(css)
      || /\.fl-row\s*\+\s*\.fl-detail\s*\{[^}]*border-top:\s*0/.test(css);
    expect(neutralised).toBe(true);
  });
});

// ── Anggaran lebar kolom: total lebar minimum set kolom yang aktif harus muat di batas bawah rentang kontainernya ──
// <=560px: kolom tanpa hideBelow; 561-760px: tanpa hideBelow='lg'; >760px (mulai 761): semua kolom.
type Col = { key: string; min: number; hide?: string };
const minOfOne = (w: string) => Number((w.match(/minmax\((\d+)px/) ?? w.match(/^(\d+)px$/))?.[1] ?? NaN);
// Lebar boleh berupa ekspresi (mis. `canCreate ? '160px' : '132px'`): dihitung dari nilai terbesar agar anggaran aman untuk semua cabang.
const minOf = (w: string) => {
  const quoted = [...w.matchAll(/'([^']*)'/g)].map(m => minOfOne(m[1]));
  return quoted.length ? Math.max(...quoted) : NaN;
};
function columnSets(src: string): Col[][] {
  const sets: Col[][] = [];
  for (const m of src.matchAll(/FinderColumn<.*?>\[\] = \[/g)) {
    const start = m.index! + m[0].length;
    const end = src.indexOf('\n  ];', start) >= 0 && (src.indexOf('\n    ];', start) < 0 || src.indexOf('\n  ];', start) < src.indexOf('\n    ];', start))
      ? src.indexOf('\n  ];', start) : src.indexOf('\n    ];', start);
    const body = src.slice(start, end);
    const cols: Col[] = [];
    for (const c of body.matchAll(/\{ key: '(\w+)'[^\n]*?width: ((?:'[^']*'|[^,'])+)(?:[^\n]*?hideBelow: '(\w+)')?/g)) cols.push({ key: c[1], min: minOf(c[2]), hide: c[3] });
    sets.push(cols);
  }
  return sets;
}
const base = baseRule();
const num = (re: RegExp, s: string) => Number(s.match(re)?.[1]);
const BASE_GAP = num(/column-gap:\s*(\d+)px/, base);
const BASE_PAD = num(/padding:\s*0\s+(\d+)px/, base);
const WIDE_GAP = num(/column-gap:\s*(\d+)px/, wideBlock);
const WIDE_PAD = num(/padding:\s*0\s+(\d+)px/, wideBlock);

function need(cols: Col[], mode: 'md' | 'lg' | 'full', width: number) {
  const vis = cols.filter(c => !(mode === 'md' && c.hide) && !(mode === 'lg' && c.hide === 'lg'));
  const [gap, pad] = width >= 900 ? [WIDE_GAP, WIDE_PAD] : [BASE_GAP, BASE_PAD];
  return vis.reduce((s, c) => s + c.min, 0) + gap * (vis.length - 1) + pad * 2;
}

// Sudah meluap SEBELUM perubahan padding (nilai rapat 8px/10px): masalah lama, dicatat agar tidak hilang. `it.fails` = harus gagal; bila diperbaiki, hapus dari daftar.
const KNOWN_OVERFLOW = new Set<string>([]);

// Selain tab di src/components/tabs, panel anak yang memakai FinderList sendiri (bukan tab) ikut dipindai.
const PANEL_FILES = ['VouchersPanel.tsx'];
const panelsDir = join(__dirname, '..');
const dirOf = (f: string) => (PANEL_FILES.includes(f) ? panelsDir : tabsDir);
const files = [...readdirSync(tabsDir).filter(f => /Tab\.tsx$/.test(f)), ...PANEL_FILES].filter(f => readFileSync(join(dirOf(f), f), 'utf8').includes('<FinderList') || /FinderColumn<.*\[\] = \[/.test(readFileSync(join(dirOf(f), f), 'utf8')));

describe('FinderList: total lebar minimum kolom muat di batas bawah tiap rentang kontainer (gap/padding efektif dari desktop.css)', () => {
  it('semua tab yang memakai FinderList terdeteksi (28 tab + panel anak VouchersPanel = 29 berkas)', () => {
    expect(files.sort()).toEqual(['AdminFeeTab.tsx', 'CapitalTab.tsx', 'CategoriesTab.tsx', 'ConsignmentTab.tsx', 'CustomersTab.tsx', 'ExpensesTab.tsx', 'HistoryTab.tsx', 'IncomeTab.tsx', 'MaterialsTab.tsx', 'MitraDailyReportTab.tsx', 'ModulesTab.tsx', 'NotificationsTab.tsx', 'OrdersTab.tsx', 'PoPeriodsTab.tsx', 'ProcurementReportTab.tsx', 'ProductReportTab.tsx', 'ProductionTab.tsx', 'ProductsTab.tsx', 'ResellersTab.tsx', 'ReviewsTab.tsx', 'RolesTab.tsx', 'SettingsTab.tsx', 'StockReportTab.tsx', 'StockTab.tsx', 'StorefrontCustomersTab.tsx', 'SuppliersTab.tsx', 'UsersTab.tsx', 'VouchersPanel.tsx', 'WalletsTab.tsx']);
  });
  for (const f of files) {
    const sets = columnSets(readFileSync(join(dirOf(f), f), 'utf8'));
    sets.forEach((cols, i) => {
      for (const [mode, w] of [['md', 560], ['lg', 561], ['full', 761]] as const) {
        const id = `${f.replace('.tsx', '')}#${i + 1}`;
        (KNOWN_OVERFLOW.has(`${id} ${mode}`) ? it.fails : it)(`${id} (${cols.length} kolom), set ${mode}: muat di ${w}px`, () => {
          expect(cols.every(c => Number.isFinite(c.min))).toBe(true);
          expect(need(cols, mode, w)).toBeLessThanOrEqual(w);
        });
      }
    });
  }
});
