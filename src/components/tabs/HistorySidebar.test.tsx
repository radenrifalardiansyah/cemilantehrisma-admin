// @vitest-environment jsdom
// Riwayat: filter Aksi/Modul di sidebar jendela (satu filter aktif, saling reset). Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import HistoryTab from '@/components/tabs/HistoryTab';
import { setupKit, click, sec, secLabel, type Kit } from '@/components/tabs/sectionTestKit';

const en = (id: string, entity: string, action: string, label: string) => ({
  id, entity, entityCollection: null, entityId: id, entityLabel: label, action, actorUsername: 'rina', actorRole: 'admin',
  createdAt: { seconds: 1796000000 }, before: null, after: null, changes: null, meta: null,
});
const ENTRIES = [
  en('a', 'orders', 'create', 'Pesanan Alfa'), en('b', 'orders', 'update', 'Pesanan Beta'),
  en('c', 'expenses', 'create', 'Biaya Gamma'), en('d', 'income', 'delete', 'Masuk Delta'),
];
let kit: Kit;
// Meniru server: entity difilter di server, from+to selalu dikirim.
const setup = () => {
  kit = setupKit({});
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const entity = new URL(url, 'http://x').searchParams.get('entity');
    return { ok: true, json: async () => ({ entries: ENTRIES.filter(e => !entity || e.entity === entity) }) };
  }));
};
beforeEach(setup);
afterEach(() => kit.cleanup());
const tab = <HistoryTab creds="x" />;
const L = { label: 'Riwayat' };
const text = () => document.body.textContent ?? '';
const shown = () => ['Alfa', 'Beta', 'Gamma', 'Delta'].filter(n => text().includes(n));
const chip = () => document.querySelector('.dsk-chip')?.textContent ?? '';
const fetchCount = () => vi.mocked(fetch).mock.calls.length;

describe('Riwayat: sidebar jendela', () => {
  it('grup Aksi dan Modul (semua modul nyata) dengan jumlah saat tanpa filter', async () => {
    await kit.show(tab, L);
    const nav = document.querySelector('nav[aria-label="Filter Riwayat"]')!;
    expect([...nav.querySelectorAll('.dsk-sb-h')].map(h => h.textContent)).toEqual(['Aksi', 'Modul']);
    expect(secLabel('all')).toBe('Semua Riwayat, 4');
    expect(secLabel('act:create')).toBe('Dibuat, 2');
    expect(secLabel('act:update')).toBe('Diubah, 1');
    expect(secLabel('act:delete')).toBe('Dihapus, 1');
    expect(secLabel('ent:orders')).toBe('Pesanan, 2');
    expect(secLabel('ent:goods-receipts')).toBe('Penerimaan Barang (GR), 0');
    expect(nav.querySelectorAll('[data-sec^="ent:"]')).toHaveLength(16);
  });
  it('klik aksi memfilter; klik modul mereset aksi (satu filter aktif); chip, judul, x', async () => {
    await kit.show(tab, L);
    await click(sec('act:create'));
    expect(shown()).toEqual(['Alfa', 'Gamma']);
    expect(chip()).toContain('Filter: Aksi Dibuat');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Riwayat / Aksi Dibuat');
    expect(sec('act:create').getAttribute('aria-current')).toBeTruthy();
    await click(sec('ent:orders'));
    expect(shown()).toEqual(['Alfa', 'Beta']);
    expect(sec('act:create').getAttribute('aria-current')).toBeNull();
    expect(chip()).toContain('Modul Pesanan');
    await click(sec('ent:goods-receipts'));            // nol: tetap aktif dan terlihat
    expect(text()).toContain('Belum ada riwayat pada periode ini');
    expect(sec('ent:goods-receipts').getAttribute('aria-current')).toBeTruthy();
    await click(document.querySelector('.dsk-chip button')!);
    expect(shown()).toHaveLength(4);
    expect(document.querySelector('.dsk-chip')).toBeNull();
  });
  it('saat filter aktif jumlah tidak ditampilkan (angka tak bisa dijamin setelah reset grup lain)', async () => {
    await kit.show(tab, L);
    await click(sec('ent:orders'));
    expect(secLabel('act:create')).toBe('Dibuat');
    expect(secLabel('all')).toBe('Semua Riwayat');
  });
  it('filter header (modul/aksi) disembunyikan saat sidebar tampil', async () => {
    await kit.show(tab, L);
    expect(text()).not.toContain('Semua Modul');
    expect(text()).not.toContain('Semua Aksi');
  });
  it('Klasik: tanpa sidebar/chip; filter header lama utuh dan daftar penuh', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(text()).toContain('Semua Modul');
    expect(text()).toContain('Semua Aksi');
    expect(shown()).toHaveLength(4);
  });
  it('sidebar tersembunyi (600px): filter header muncul lagi', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    expect(text()).toContain('Semua Modul');
    expect(text()).toContain('Semua Aksi');
    await act(async () => {});
    expect(shown()).toHaveLength(4);
  });
  it('fetch di jendela sama dengan Klasik (satu muat awal)', async () => {
    await kit.show(tab, L);
    const inChrome = fetchCount();
    kit.cleanup(); setup();
    await kit.show(tab, { ...L, chrome: false });
    expect(fetchCount()).toBe(inChrome);
  });
});
