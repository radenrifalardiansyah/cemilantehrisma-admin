// @vitest-environment jsdom
// Slot `footer` FinderList: baris total/ringkasan di dasar tabel, di DALAM kartu daftar (.fl-list), bukan teks lepas di bawahnya.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import FinderList, { type FinderColumn } from '@/components/FinderList';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Row { id: string; name: string }
const columns: FinderColumn<Row>[] = [
  { key: 'name', header: 'Nama', width: 'minmax(120px,1fr)', cell: r => r.name },
];
const rows: Row[] = [{ id: 'a', name: 'Satu' }, { id: 'b', name: 'Dua' }];

let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const render = (footer?: React.ReactNode, data: Row[] = rows) =>
  act(() => root.render(<FinderList label="Uji" style="finder" rows={data} rowKey={r => r.id} columns={columns} footer={footer} />));

describe('FinderList: footer', () => {
  it('footer dirender di dalam .fl-list sebagai elemen TERAKHIR, setelah semua baris', () => {
    render(<span>Total (2 data): 10</span>);
    const list = host.querySelector('.fl-list')!;
    const foot = list.querySelector('.fl-foot')!;
    expect(foot).not.toBeNull();
    expect(foot.textContent).toBe('Total (2 data): 10');
    expect(list.lastElementChild).toBe(foot);
    expect(foot.getAttribute('role')).toBe('row');
    expect(foot.querySelector('[role="cell"]')).not.toBeNull();
  });

  it('tanpa prop footer tidak ada .fl-foot (tab lain tidak berubah)', () => {
    render();
    expect(host.querySelector('.fl-foot')).toBeNull();
  });

  it('footer tidak dihitung sebagai baris data dan tidak mengganggu baris', () => {
    render(<b>Total</b>);
    expect(host.querySelectorAll('.fl-row')).toHaveLength(2);
    expect(host.querySelectorAll('[role="columnheader"]')).toHaveLength(1);
  });

  it('footer per kolom: satu sel per kolom, sejajar (grid yang sama), kolom tanpa footer = sel kosong', () => {
    const cols: FinderColumn<Row>[] = [
      { key: 'name', header: 'Nama', width: '1fr', footer: <b>Total</b>, cell: r => r.name },
      { key: 'n', header: 'Jumlah', width: '80px', align: 'right', hideBelow: 'md', cell: () => '1' },
      { key: 'v', header: 'Nilai', width: '90px', align: 'right', footer: '99', cell: () => '2' },
    ];
    act(() => root.render(<FinderList label="Uji" style="finder" rows={rows} rowKey={r => r.id} columns={cols} footer={<i>diabaikan</i>} />));
    const foot = host.querySelector('.fl-list > .fl-foot')!;
    expect(foot.classList.contains('fl-foot-cols')).toBe(true);
    const cells = foot.querySelectorAll('[role="cell"]');
    expect(cells).toHaveLength(3);
    expect(cells[0].textContent).toBe('Total');
    expect(cells[1].textContent).toBe('');
    expect(cells[1].className).toContain('fl-hide-md');     // ikut disembunyikan bersama kolomnya
    expect(cells[2].textContent).toBe('99');
    expect(cells[2].className).toContain('fl-r');
    expect(foot.textContent).not.toContain('diabaikan');
  });
});
