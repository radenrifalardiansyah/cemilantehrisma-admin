// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Clock } from 'lucide-react';
import WidgetCard from './WidgetCard';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const dir = join(process.cwd(), 'src/components/desktop');
const css = readFileSync(join(dir, 'desktop.css'), 'utf8');
const rule = (sel: string) => { const i = css.indexOf(sel + ' {'); expect(i, sel).toBeGreaterThan(-1); return css.slice(i, css.indexOf('}', i)); };

describe('CSS gaya kaca widget', () => {
  it('kaca = latar semi-transparan + blur hanya pada .dsk-wg-glass; radius besar, garis tepi tipis', () => {
    const r = rule('.dsk-wg-glass');
    expect(r).toMatch(/backdrop-filter:\s*blur\(2\dpx\)/);
    expect(r).toMatch(/rgba\(18,10,6,\.55\)/);
    expect(Number(/border-radius:\s*(\d+)px/.exec(r)![1])).toBeGreaterThanOrEqual(22);
  });
  it('backdrop-filter pada kelas widget hanya di .dsk-wg-glass (kartu Catatan/.dsk-wg polos tetap tanpa blur)', () => {
    for (const line of css.split('\n')) {
      if (!/backdrop-filter/.test(line) || !/\.dsk-wg/.test(line) || /^\s*(\/\*|\*)/.test(line) || /\*\/\s*$/.test(line)) continue;
      expect(/^\s*(\.dsk-wg-glass|@supports|@media)/.test(line), line).toBe(true);
    }
    expect(rule('.dsk-wg')).not.toMatch(/backdrop-filter/);
  });
  it('fallback bila backdrop-filter tak didukung (@supports not) dan reduced-transparency lebih pekat tanpa blur', () => {
    expect(css).toMatch(/@supports not \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\) \{ \.dsk-wg-glass \{ background: rgba\(18,10,6,\.88\)/);
    expect(css).toMatch(/@media \(prefers-reduced-transparency: reduce\) \{ \.dsk-wg-glass \{[^}]*backdrop-filter: none/);
  });
  it('widget tidak memakai position:fixed/portal (acuan fixed leluhur ber-backdrop-filter tidak berpindah)', () => {
    for (const f of ['WidgetCard.tsx', 'WelcomeWidget.tsx', 'CalendarWidget.tsx']) {
      const src = readFileSync(join(dir, 'widgets', f), 'utf8');
      expect(src, f).not.toMatch(/createPortal|position:\s*'?fixed|fixed inset/);
    }
    for (const line of css.split('\n')) if (/^\.dsk-wg/.test(line)) expect(line, line).not.toMatch(/position:\s*fixed/);
  });
  it('semua kelas kaca/sambutan/kalender hanya berawalan .dsk-wg (tidak bocor ke Klasik)', () => {
    const block = css.slice(css.indexOf('/* ── Gaya kaca widget'), css.indexOf('/* ── Pengaturan tampilan Desktop'));
    for (const line of block.split('\n')) if (/\{/.test(line) && !/^\s*(\/\*|@)/.test(line)) expect(/^\s*(\.dsk-wg|button\.dsk-wg)/.test(line), line).toBe(true);
  });
});

describe('WidgetCard varian kaca', () => {
  let host: HTMLDivElement; let root: Root;
  beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); });
  const render = (type: string) => act(() => root.render(<WidgetCard Icon={Clock} title="T" size="m" data-type={type}>x</WidgetCard>));
  it('kartu kaca untuk semua tipe kecuali note', () => {
    render('clock');
    expect(host.querySelector('.dsk-wg')!.classList.contains('dsk-wg-glass')).toBe(true);
    render('note');
    expect(host.querySelector('.dsk-wg')!.classList.contains('dsk-wg-glass')).toBe(false);
  });
});
