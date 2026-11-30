// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import CalendarWidget, { addDaysISO, monthGrid, todayWib } from './CalendarWidget';
import type { WidgetProps } from './registry';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const agenda = vi.hoisted(() => ({ value: { items: [] as unknown[], status: 'ok' as string } }));
vi.mock('./use-widget-summary', async orig => ({ ...(await orig<object>()), useAgenda: () => agenda.value }));

let host: HTMLDivElement; let root: Root;
const openTab = vi.fn();
const onConfigChange = vi.fn();
function mount(over: Partial<WidgetProps> = {}) {
  const p: WidgetProps = { id: 'c', size: 'l', config: { notes: [] }, onConfigChange, active: true, creds: '', can: () => true, openTab, ...over };
  act(() => root.render(<CalendarWidget {...p} />));
}
const q = (s: string) => document.querySelector<HTMLElement>(s)!;
const qa = (s: string) => Array.from(document.querySelectorAll<HTMLElement>(s));
const click = (el: Element | null) => act(() => { (el as HTMLElement).click(); });
const day = (iso: string) => q(`[data-date="${iso}"]`);
const btn = (text: string) => qa('button').find(b => b.textContent!.trim() === text || b.getAttribute('aria-label') === text)!;

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(Date.UTC(2026, 10, 30, 5, 0, 0));   // Senin 30 Nov 2026, 12:00 WIB
  agenda.value = { items: [], status: 'ok' }; openTab.mockReset(); onConfigChange.mockReset();
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

describe('monthGrid', () => {
  it('November 2026 mulai Senin: 1 Nov = Minggu di kolom ke-7 (indeks 6), 42 sel', () => {
    const g = monthGrid(2026, 10);
    expect(g).toHaveLength(42);
    expect(g[0].iso).toBe('2026-10-26');            // Senin 26 Okt
    expect(g[6]).toMatchObject({ iso: '2026-11-01', inMonth: true, sunday: true });
    expect(g.filter(d => d.inMonth)).toHaveLength(30);
  });
  it('Februari 2028 kabisat memuat 29 hari; Maret 2026 berawal di Minggu', () => {
    expect(monthGrid(2028, 1).filter(d => d.inMonth)).toHaveLength(29);
    expect(monthGrid(2026, 1).filter(d => d.inMonth)).toHaveLength(28);
  });
  it('addDaysISO dan todayWib menyeberang bulan/zona', () => {
    expect(addDaysISO('2026-12-31', 1)).toBe('2027-01-01');
    expect(todayWib(new Date(Date.UTC(2026, 10, 30, 18, 0, 0)))).toBe('2026-12-01');
  });
});

describe('CalendarWidget: butir gabungan lewat jatuh tempo dan gagal muat', () => {
  it('butir "lewat jatuh tempo" tampil di atas agenda, bukan titik di grid; penanda gagal memuat tanpa mengosongkan', () => {
    agenda.value = { status: 'ok', failed: true, items: [
      { date: '2026-10-26', kind: 'receivable', title: 'Piutang lewat jatuh tempo (3 rekap)', amount: 9, tab: 'consignment', overdue: true },
      { date: '2026-12-02', kind: 'payable', title: 'Supplier B', amount: 1, tab: 'purchase-orders', overdue: false },
    ] } as never;
    mount({ config: { notes: [] } });
    expect(day('2026-10-26').querySelector('.dsk-wg-dots')).toBeNull();
    const first = qa('.dsk-wg-aitem')[0];
    expect(first.querySelector('.tx')!.textContent).toBe('Piutang lewat jatuh tempo (3 rekap)');
    expect(first.querySelector('.dt')!.textContent).toBe('!');
    expect(document.body.textContent).toContain('Gagal memuat jatuh tempo (data lama)');
    expect(qa('.dsk-wg-aitem .tx')).toHaveLength(2);
  });
});

describe('CalendarWidget', () => {
  it('judul bulan, header Sen..Min, hari ini aria-current dan bertanda; Minggu merah; tanggal luar bulan redup', () => {
    mount();
    expect(q('.dsk-wg-cbar b').textContent).toBe('November 2026');
    expect(qa('.dsk-wg-wd').map(e => e.textContent)).toEqual(['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']);
    expect(day('2026-11-30').getAttribute('aria-current')).toBe('date');
    expect(day('2026-11-30').dataset.today).toBe('true');
    expect(qa('[aria-current="date"]')).toHaveLength(1);
    expect(day('2026-11-01').dataset.sun).toBe('true');
    expect(day('2026-10-26').dataset.out).toBe('true');
    expect(day('2026-11-30').getAttribute('aria-label')).toContain('Senin, 30 November 2026');
  });

  it('navigasi bulan; Hari ini aktif hanya bila bukan bulan ini dan mengembalikan', () => {
    mount();
    expect((btn('Hari ini') as HTMLButtonElement).disabled).toBe(true);
    click(btn('Bulan berikutnya'));
    expect(q('.dsk-wg-cbar b').textContent).toBe('Desember 2026');
    expect((btn('Hari ini') as HTMLButtonElement).disabled).toBe(false);
    click(btn('Bulan sebelumnya')); click(btn('Bulan sebelumnya'));
    expect(q('.dsk-wg-cbar b').textContent).toBe('Oktober 2026');
    click(btn('Hari ini'));
    expect(q('.dsk-wg-cbar b').textContent).toBe('November 2026');
  });

  it('titik agenda per jenis: libur (17 Agu), jatuh tempo, catatan; agenda mendatang 30 hari memuat gabungan berurutan', () => {
    agenda.value = { status: 'ok', items: [{ date: '2026-12-05', kind: 'receivable', title: 'Warung A', amount: 100000, tab: 'consignment', overdue: false }] };
    mount({ config: { notes: [{ id: 'n1', date: '2026-12-02', text: 'Cek stok' }] } });
    click(btn('Bulan berikutnya'));
    expect(day('2026-12-25').querySelector('i[data-k="holiday"]')).not.toBeNull();   // Natal
    expect(day('2026-12-05').querySelector('i[data-k="due"]')).not.toBeNull();
    expect(day('2026-12-02').querySelector('i[data-k="note"]')).not.toBeNull();
    const rows = qa('.dsk-wg-aitem .tx').map(e => e.textContent);
    expect(rows.slice(0, 2)).toEqual(['Cek stok', 'Piutang: Warung A']);
    expect(rows.some(r => r.includes('Natal'))).toBe(true);
    const dates = qa('.dsk-wg-aitem .dt').map(e => e.textContent);
    expect(dates[0]).toBe('2 Des');
  });

  it('klik jatuh tempo membuka tab terkait; overdue bertanda "Lewat"', () => {
    agenda.value = { status: 'ok', items: [{ date: '2026-12-01', kind: 'payable', title: 'Supplier B', amount: 5, tab: 'purchase-orders', overdue: true }] };
    mount();
    expect(q('.dsk-wg-aitem .od').textContent).toBe('Lewat');
    click(q('button.dsk-wg-aitem'));
    expect(openTab).toHaveBeenCalledWith('purchase-orders');
  });

  it('klik tanggal memilih (agenda tanggal itu), klik lagi melepas', () => {
    mount({ config: { notes: [{ id: 'n1', date: '2026-12-02', text: 'Cek stok' }] } });
    click(day('2026-11-05'));
    expect(day('2026-11-05').getAttribute('aria-selected')).toBe('true');
    expect(q('.dsk-wg-ahead').textContent).toBe('Agenda 5 Nov');
    expect(q('.dsk-wg-amsg').textContent).toBe('Tidak ada agenda');
    click(day('2026-11-05'));
    expect(q('.dsk-wg-ahead').textContent).toBe('Agenda mendatang');
  });

  it('tambah catatan untuk tanggal terpilih: Enter menyimpan config valid; kosong tidak menyimpan; Esc membatalkan', () => {
    mount();
    click(day('2026-12-01')); // bulan berganti ke Desember lewat sel luar bulan
    click(btn('+ Tambah catatan'));
    const input = q('.dsk-wg-add input') as HTMLInputElement;
    expect(input.maxLength).toBe(80);
    const type = (v: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, v); input.dispatchEvent(new Event('input', { bubbles: true })); });
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(onConfigChange).not.toHaveBeenCalled();
    type('Bayar listrik');
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    const arg = onConfigChange.mock.calls[0][0] as { notes: { id: string; date: string; text: string }[] };
    expect(arg.notes).toHaveLength(1);
    expect(arg.notes[0]).toMatchObject({ date: '2026-12-01', text: 'Bayar listrik' });
    expect(arg.notes[0].id).toMatch(/^[a-z0-9]{1,16}$/);
    click(btn('+ Tambah catatan'));
    act(() => { (q('.dsk-wg-add input')).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(document.querySelector('.dsk-wg-add')).toBeNull();
  });

  it('hapus catatan memanggil onConfigChange tanpa catatan itu; penuh (40) menonaktifkan tambah dengan pesan', () => {
    const notes = Array.from({ length: 40 }, (_, i) => ({ id: `n${i}`, date: '2026-12-01', text: `c${i}` }));
    mount({ config: { notes } });
    expect((btn('+ Tambah catatan') as HTMLButtonElement).disabled).toBe(true);
    expect(document.body.textContent).toContain('Maksimal 40 catatan');
    click(day('2026-12-01'));
    click(q('.del'));
    expect((onConfigChange.mock.calls[0][0] as { notes: unknown[] }).notes).toHaveLength(39);
  });

  it.each(['forbidden', 'error'])('useAgenda %s: libur + catatan saja dengan keterangan kecil', status => {
    agenda.value = { status, items: [{ date: '2026-12-05', kind: 'receivable', title: 'Warung A', amount: 1, tab: 'consignment', overdue: false }] };
    mount({ config: { notes: [{ id: 'n1', date: '2026-12-02', text: 'Cek stok' }] } });
    expect(qa('.dsk-wg-aitem .tx')[0].textContent).toBe('Cek stok');
    expect(qa('.dsk-wg-aitem .tx').some(e => e.textContent!.includes('Warung A'))).toBe(false);
    expect(document.body.textContent).toContain('Jatuh tempo tidak tersedia');
  });

  it('panah keyboard memindah pilihan antar tanggal (kiri/kanan = 1 hari, atas/bawah = 7) lintas bulan', () => {
    mount();
    const d = day('2026-11-30');
    act(() => d.focus());
    act(() => { d.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
    expect(q('.dsk-wg-cbar b').textContent).toBe('Desember 2026');
    expect(document.activeElement).toBe(day('2026-12-01'));
    act(() => { day('2026-12-01').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    expect(document.activeElement).toBe(day('2026-12-08'));
  });

  it('legenda memuat Libur, Jatuh tempo, Catatan', () => {
    mount();
    expect(q('.dsk-wg-leg').textContent).toContain('Libur');
    expect(q('.dsk-wg-leg').textContent).toContain('Jatuh tempo');
    expect(q('.dsk-wg-leg').textContent).toContain('Catatan');
  });
});
