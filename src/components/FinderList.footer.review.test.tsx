// @vitest-environment jsdom
// Review Aisha: footer per kolom FinderList (71efbff) - paritas sel dengan baris, aksesibilitas, urutan CSS.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import FinderList, { type FinderColumn } from '@/components/FinderList';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
interface Row { id: string; n: number }
const columns: FinderColumn<Row>[] = [
  { key: 'a', header: 'A', width: '1fr', footer: <b>Total</b>, cell: r => r.id },
  { key: 'b', header: 'B', width: '80px', align: 'right', hideBelow: 'md', footer: <span>9</span>, cell: r => r.n },
  { key: 'c', header: 'C', width: '80px', hideBelow: 'lg', cell: r => r.n },
  { key: 'd', srLabel: 'Aksi', width: '40px', footer: 0, cell: () => 'x' },
];
const rows: Row[] = [{ id: 'a', n: 1 }, { id: 'b', n: 2 }];
let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = (cols = columns, footer?: React.ReactNode) =>
  act(() => root.render(<FinderList label="Uji" style="finder" rows={rows} rowKey={r => r.id} columns={cols} footer={footer} />));

describe('FinderList footer per kolom: paritas dengan baris', () => {
  it('jumlah sel footer = jumlah kolom, kelas (align/hideBelow) sama dengan sel baris di kolom yang sama', () => {
    render();
    const row = host.querySelector('.fl-row')!;
    const foot = host.querySelector('.fl-foot-cols')!;
    expect(foot.children.length).toBe(columns.length);
    [...row.children].forEach((cell, i) => expect(foot.children[i].className).toBe(cell.className));
    expect([...foot.children].every(c => c.getAttribute('role') === 'cell')).toBe(true);
  });
  it('footer bernilai 0 (angka nol) tetap memicu mode per kolom dan dirender', () => {
    render([{ key: 'a', header: 'A', width: '1fr', footer: 0, cell: r => r.id }], <i>cadangan</i>);
    expect(host.querySelector('.fl-foot-cols')!.textContent).toBe('0');
    expect(host.textContent).not.toContain('cadangan');
  });
});

describe('FinderList footer: aksesibilitas', () => {
  it('aria-rowcount menghitung baris footer (header + baris data + footer)', () => {
    render();
    const actual = host.querySelectorAll('[role="row"]').length;       // header + 2 baris + footer = 4
    expect(Number(host.querySelector('[role="table"]')!.getAttribute('aria-rowcount'))).toBe(actual);
  });
});

describe('desktop.css: footer per kolom', () => {
  const css = readFileSync(join(__dirname, 'desktop', 'desktop.css'), 'utf8');
  it('padding .fl-foot-cols tidak ditimpa .fl-foot yang selektornya sama kuat dan dideklarasikan sesudahnya', () => {
    const iCols = css.indexOf('.fl-foot-cols {');
    const iFoot = css.indexOf('.fl-foot {');
    expect(iCols).toBeGreaterThan(-1);
    expect(iFoot).toBeGreaterThan(-1);
    // spesifisitas sama (0,3,0): yang dideklarasikan belakangan menang, jadi .fl-foot-cols harus sesudah .fl-foot agar padding 8px-nya berlaku di semua lebar
    expect(iCols).toBeGreaterThan(iFoot);
  });
});
