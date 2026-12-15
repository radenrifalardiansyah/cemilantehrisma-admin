// @vitest-environment jsdom
// Modal & Prive: daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama; aksi massal = seleksi ∩ terfilter.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import CapitalTab from '@/components/tabs/CapitalTab';
import { setupKit, click, sec, rowTexts, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const en = (id: string, type: 'modal' | 'prive', amount: number, note: string, sourceId: string | null) =>
  ({ id, type, amount, date: '2026-01-10', note, walletId: null, sourceId, sourceName: sourceId ? `Sumber ${sourceId}` : null });
const ENTRIES = [
  en('e1', 'modal', 1100000, 'Catatan Satu', 's1'), en('e2', 'modal', 2200000, 'Catatan Dua', 's2'),
  en('e3', 'prive', 4400000, 'Catatan Tiga', 's1'), en('e4', 'prive', 8800000, '', null),
];
const src = (id: string | null, name: string) => ({ id, name, sortOrder: 0, modal: 0, prive: 0, remaining: 0, entryCount: 99 });
const SOURCES = [src('s1', 'Sumber s1'), src('s2', 'Sumber s2'), src(null, 'Tanpa sumber')];
let kit: Kit;
const routes = () => ({ '/api/capital': { entries: ENTRIES }, '/api/capital-sources': { sources: SOURCES }, '/api/wallets': { wallets: [] } });
beforeEach(() => { kit = setupKit(routes()); localStorage.setItem('viewMode:capital', 'table'); });
afterEach(() => kit.cleanup());
const tab = <CapitalTab creds="x" />;
const L = { label: 'Modal & Prive' };
const table = () => document.querySelector('[role="table"][aria-label="Daftar modal dan prive"]');
const boxes = () => [...document.querySelectorAll<HTMLButtonElement>('button')].filter(b => b.className.includes('w-[18px]'));
const rowOf = (t: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(t))!;
const narrowText = (row: Element) => [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });

describe('Modal & Prive: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per catatan', async () => {
    await kit.show(tab, L);
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Pilih', 'Catatan', 'Jumlah', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(4);
  });
  it('lebar sempit: tipe, tanggal, sumber, jumlah, aksi tetap terlihat tanpa sel fl-hide-*', async () => {
    await kit.show(tab, L);
    const v = narrowText(rowOf('1.100.000'));
    for (const x of ['Modal Masuk', '2026', 'Sumber s1', '+Rp']) expect(v).toContain(x);
    expect(rowOf('8.800.000').textContent).toContain('Tanpa sumber');
    expect(document.querySelector('.fl-list [class*="fl-hide-"]')).toBeNull();
    expect(rowOf('4.400.000').querySelector('button[aria-label="Edit"]')).not.toBeNull();
    expect(rowOf('4.400.000').querySelector('button[aria-label="Riwayat perubahan"]')).not.toBeNull();
  });
  it('tombol catatan membuka/menutup catatan; hanya ada bila catatan terisi', async () => {
    await kit.show(tab, L);
    expect(rowOf('8.800.000').querySelector('button[aria-label="Lihat catatan"]')).toBeNull();
    expect(document.querySelector('.fl-detail')).toBeNull();
    await click(rowOf('1.100.000').querySelector('button[aria-label="Lihat catatan"]')!);
    expect(document.querySelector('.fl-detail')!.textContent).toContain('Catatan Satu');
    await click(rowOf('1.100.000').querySelector('button[aria-label="Lihat catatan"]')!);
    expect(document.querySelector('.fl-detail')).toBeNull();
  });
  it('checkbox berlabel saat finder aktif; seleksi menandai baris', async () => {
    await kit.show(tab, L);
    expect(boxes()[0].getAttribute('aria-label')).toBe('Pilih semua di halaman ini');
    await click(rowOf('2.200.000').querySelector('button[aria-label^="Pilih catatan"]')!);
    expect(rowOf('2.200.000').getAttribute('data-selected')).toBe('true');
    expect(document.body.textContent).toContain('1 dipilih');
  });
  it('hapus massal hanya mengirim id yang terlihat (seleksi ∩ terfilter); filter dan pencarian mengosongkan seleksi', async () => {
    await kit.show(tab, L);
    await click(boxes()[0]);
    expect(document.body.textContent).toContain('4 dipilih');
    await click(sec('type:prive'));
    expect(document.body.textContent).not.toContain('dipilih');
    await click(boxes()[0]);
    expect(document.body.textContent).toContain('2 dipilih');
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder="Cari catatan…"]')!, 'Tiga');
    expect(document.body.textContent).not.toContain('dipilih');
    expect(rowTexts()).toHaveLength(1);
    await click(sec('all'));
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder="Cari catatan…"]')!, '');
    await click(sec('type:modal'));
    await click(boxes()[0]);
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;
    await click(bar);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await settle();
    const call = vi.mocked(fetch).mock.calls.find(c => String(c[0]).endsWith('/api/capital/bulk-delete'))!;
    expect(JSON.parse((call[1] as RequestInit).body as string).ids).toEqual(['e1', 'e2']);
  });
  it('Klasik tanpa chrome dan Kartu: tanpa .fl-list dan checkbox tanpa label', async () => {
    kit.cleanup(); kit = setupKit(routes());
    localStorage.setItem('viewMode:capital', 'table');
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('1.100.000');
    expect(boxes().every(b => !b.hasAttribute('aria-label'))).toBe(true);
    kit.cleanup(); kit = setupKit(routes());
    localStorage.setItem('viewMode:capital', 'card');
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('1.100.000');
    expect(boxes().every(b => !b.hasAttribute('aria-label'))).toBe(true);
  });
});

describe('Modal & Prive: total Sumber Modal', () => {
  it('menampilkan dipinjam, dikembalikan, sisa, penyesuaian tanpa sumber, dan saldo', async () => {
    kit.cleanup();
    kit = setupKit({
      '/api/capital': { entries: [en('m', 'modal', 900000, '', 's1'), en('p', 'prive', 300000, '', 's1'), { ...en('a', 'modal', 50000, '', null), isAdjustment: true }] },
      '/api/capital-sources': { sources: [{ ...src('s1', 'Sumber s1'), modal: 900000, prive: 300000, remaining: 600000 }] },
      '/api/wallets': { wallets: [] },
    });
    await kit.show(tab, L);
    const rows = [...document.querySelectorAll('dl[aria-label="Total sumber modal"] > div')].map(d => d.textContent!.replace(/\s/g, ''));
    expect(rows).toHaveLength(5);
    ['900.000', '300.000', '600.000', '50.000', '650.000'].forEach((v, i) => expect(rows[i]).toMatch(new RegExp(`Rp${v.replace('.', '\\.')}$`)));
    expect(rows[3]).toContain('Penyesuaiantanpasumber(1catatan)');
  });
});
