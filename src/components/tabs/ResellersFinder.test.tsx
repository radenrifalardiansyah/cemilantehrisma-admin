// @vitest-environment jsdom
// Reseller: daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import ResellersTab from '@/components/tabs/ResellersTab';
import { setupKit, click, sec, rowTexts, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@react-pdf/renderer', () => ({ pdf: vi.fn(), Document: () => null, Page: () => null, View: () => null, Text: () => null, Image: () => null, StyleSheet: { create: (s: unknown) => s }, Font: { register: () => {} } }));
vi.mock('@/lib/pdf/GenericTablePDF', () => ({ default: () => null }));
vi.mock('@/lib/pdf/useStoreHeader', () => ({ useStoreHeader: () => ({}) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const rs = (id: string, name: string, status: string, extra: Record<string, unknown> = {}) => ({ id, name, phone: '0812', status, ...extra });
const RESELLERS = [
  rs('r1', 'Reseller Alfa', 'pending', { city: 'Bogor', address: 'Jl. Mawar 1' }),
  rs('r2', 'Reseller Beta', 'approved', { type: 'company' }),
  rs('r3', 'Reseller Gamma', 'approved', { type: 'personal' }),
  rs('r4', 'Reseller Delta', 'rejected', { type: 'company' }),
];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/resellers': { resellers: RESELLERS }, '/api/customers': { customers: [] }, '/api/master-banks': { banks: [] } }); });
afterEach(() => kit.cleanup());
const tab = <ResellersTab creds="x" />;
const L = { label: 'Reseller' };
const table = () => document.querySelector('[role="table"][aria-label="Daftar reseller"]');
const rowOf = (name: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(name))!;
const selectAll = () => document.querySelector<HTMLButtonElement>('[aria-label="Pilih semua di halaman ini"]')!;
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === method);

describe('Reseller: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per reseller', async () => {
    await kit.show(tab, L);
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Pilih', 'No', 'Reseller', 'Bergabung', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(4);
    expect(rowTexts()[0]).toContain('Reseller Alfa');
    expect(rowTexts()[0]).toContain('Menunggu');
    expect(rowTexts()[0]).toContain('0812 · Bogor');
  });
  it('baris mengikuti filter sidebar', async () => {
    await kit.show(tab, L);
    await click(sec('status:approved'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(2);
    await click(sec('type:company'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(2);
    expect(rowTexts().join(' ')).toContain('Reseller Delta');
  });
  it('Setujui/Tolak hanya untuk status Menunggu; Setujui mengirim PUT untuk reseller itu', async () => {
    await kit.show(tab, L);
    expect(rowOf('Reseller Beta').querySelector('[aria-label="Setujui"]')).toBeNull();
    await click(rowOf('Reseller Alfa').querySelector('[aria-label="Setujui"]')!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const hit = [...calls('PUT'), ...calls('PATCH')].map(c => String(c[0]));
    expect(hit.some(u => u.includes('/api/resellers/r1'))).toBe(true);
    expect(hit.filter(u => !u.includes('r1'))).toEqual([]);
  });
  it('detail dibuka lewat tombol chevron dan memuat alamat', async () => {
    await kit.show(tab, L);
    expect(document.body.textContent).not.toContain('Jl. Mawar 1');
    await click(rowOf('Reseller Alfa').querySelector('[aria-label="Lihat detail"]')!);
    expect(document.querySelector('.fl-detail')!.textContent).toContain('Jl. Mawar 1');
    await click(rowOf('Reseller Alfa').querySelector('[aria-label="Sembunyikan detail"]')!);
    expect(document.querySelector('.fl-detail')).toBeNull();
  });
  it('Edit membuka form reseller', async () => {
    await kit.show(tab, L);
    await click(rowOf('Reseller Gamma').querySelector('[aria-label="Edit"]')!);
    expect(document.querySelector('.modal-title')?.textContent ?? '').toMatch(/edit/i);
  });
  it('hapus per baris mengirim DELETE untuk reseller itu saja', async () => {
    await kit.show(tab, L);
    await click(rowOf('Reseller Delta').querySelector('[aria-label="Hapus"]')!);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const dels = calls('DELETE').map(c => String(c[0]));
    expect(dels.some(u => u.endsWith('/api/resellers/r4'))).toBe(true);
    expect(dels.filter(u => !u.endsWith('/r4'))).toEqual([]);
  });
  it('pilih semua + hapus massal = seleksi ∩ terfilter', async () => {
    await kit.show(tab, L);
    await click(selectAll());
    expect(document.body.textContent).toContain('4 dipilih');
    await click(sec('status:rejected'));
    expect(document.body.textContent).not.toContain('dipilih');
    await click(rowOf('Reseller Delta').querySelector('[aria-label="Pilih reseller Reseller Delta"]')!);
    expect(rowOf('Reseller Delta').getAttribute('data-selected')).toBe('true');
    expect(document.body.textContent).toContain('1 dipilih');
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;
    await click(bar);
    await click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    const bodies = vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'DELETE').map(c => String(c[0]));
    expect(bodies.filter(u => !u.endsWith('/r4'))).toEqual([]);
    expect(bodies.some(u => u.endsWith('/r4'))).toBe(true);
  });
  it('Klasik (tanpa chrome): tanpa .fl-list dan checkbox tanpa label finder', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(table()).toBeNull();
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Reseller Alfa');
    expect(document.querySelector('[aria-label="Pilih semua di halaman ini"]')).toBeNull();
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:resellers', 'card');
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('Reseller Beta');
  });
  it('a11y: aria-rowcount, checkbox berlabel unik, kolom aksi punya label sr-only', async () => {
    await kit.show(tab, L);
    expect(table()!.getAttribute('aria-rowcount')).toBe('5');
    const labels = [...table()!.querySelectorAll('.fl-row [aria-label^="Pilih "]')].map(b => b.getAttribute('aria-label'));
    expect(labels).toHaveLength(4);
    expect(new Set(labels).size).toBe(4);
    const heads = [...table()!.querySelectorAll('[role="columnheader"]')];
    expect(heads[heads.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
  });
  it('lebar sempit: nama, status, jenis, HP, kota tetap terlihat tanpa sel fl-hide-*', async () => {
    await kit.show(tab, { ...L, width: 420 });
    const row = rowOf('Reseller Alfa');
    const visible = [...row.querySelectorAll('[role="cell"]')].filter(c => !c.className.includes('fl-hide-')).map(c => c.textContent).join(' ');
    for (const t of ['Reseller Alfa', 'Menunggu', 'Personal', '0812', 'Bogor']) expect(visible).toContain(t);
    expect(row.querySelector('[aria-label="Edit"]')).not.toBeNull();
  });
});
