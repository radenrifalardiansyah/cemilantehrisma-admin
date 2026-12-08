// @vitest-environment jsdom
// Riwayat: daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HistoryTab from '@/components/tabs/HistoryTab';
import { setupKit, click, sec, rowTexts, typeInto, type Kit } from '@/components/tabs/sectionTestKit';

const en = (id: string, entity: string, action: string, label: string) => ({
  id, entity, entityCollection: null, entityId: id, entityLabel: label, action, actorUsername: 'rina', actorRole: 'admin',
  createdAt: { seconds: 1796000000 }, before: null, after: null, changes: null, meta: null,
});
const ENTRIES = [
  en('a', 'orders', 'create', 'Pesanan Alfa'), en('b', 'orders', 'update', 'Pesanan Beta'),
  en('c', 'expenses', 'create', 'Biaya Gamma'), en('d', 'income', 'delete', 'Masuk Delta'),
];
let kit: Kit;
beforeEach(() => {
  kit = setupKit({});
  localStorage.setItem('viewMode:history', 'table');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const entity = new URL(url, 'http://x').searchParams.get('entity');
    return { ok: true, json: async () => ({ entries: ENTRIES.filter(e => !entity || e.entity === entity) }) };
  }));
});
afterEach(() => kit.cleanup());
const tab = <HistoryTab creds="x" />;
const L = { label: 'Riwayat' };
const table = () => document.querySelector('[role="table"][aria-label="Daftar riwayat"]');
const rowOf = (t: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(t))!;
const narrowText = (row: Element) => [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');

describe('Riwayat: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per entri', async () => {
    await kit.show(tab, L);
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['No', 'Data', 'Modul', 'Waktu', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(4);
  });
  it('baris mengikuti filter sidebar dan pencarian', async () => {
    await kit.show(tab, L);
    await click(sec('act:create'));
    expect(rowTexts()).toHaveLength(2);
    await click(sec('all'));
    await typeInto(document.querySelector<HTMLInputElement>('input[placeholder^="Cari nama data"]')!, 'delta');
    expect(rowTexts()).toHaveLength(1);
  });
  it('lebar sempit: nama, aksi, modul, pengguna, waktu tetap terlihat tanpa sel fl-hide-*', async () => {
    await kit.show(tab, L);
    const v = narrowText(rowOf('Pesanan Alfa'));
    for (const x of ['Pesanan Alfa', 'Dibuat', 'Pesanan', 'rina (admin)', '2026']) expect(v).toContain(x);
    // Hanya kolom nomor urut (dekoratif) yang boleh hilang di lebar sempit.
    expect([...document.querySelectorAll('.fl-list [class*="fl-hide-"]')].every(c => /^(\d+|No)$/.test(c.textContent ?? ''))).toBe(true);
  });
  it('tombol detail membuka dan menutup rincian entri; berlabel', async () => {
    await kit.show(tab, L);
    expect(document.querySelector('.fl-detail')).toBeNull();
    await click(rowOf('Pesanan Alfa').querySelector('button[aria-label="Lihat detail"]')!);
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(1);
    await click(rowOf('Pesanan Alfa').querySelector('button[aria-label="Tutup detail"]')!);
    expect(document.querySelector('.fl-detail')).toBeNull();
  });
  it('Klasik tanpa chrome dan Kartu: tanpa .fl-list', async () => {
    kit.cleanup(); kit = setupKit({});
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ entries: ENTRIES }) })));
    localStorage.setItem('viewMode:history', 'table');
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Pesanan Alfa');
    kit.cleanup(); kit = setupKit({});
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ entries: ENTRIES }) })));
    localStorage.setItem('viewMode:history', 'card');
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Pesanan Alfa');
  });
});
