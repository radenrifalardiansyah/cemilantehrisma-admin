// @vitest-environment jsdom
// Ulasan: daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import ReviewsTab from '@/components/tabs/ReviewsTab';
import { setupKit, click, sec, rowTexts, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const rv = (id: string, customerName: string, approved: boolean, rating = 4) => ({ id, customerName, rating, comment: `komentar panjang ${customerName}`, approved });
const REVIEWS = [rv('a', 'Ani', false, 2), rv('b', 'Bima', true, 5), rv('c', 'Cici', true), rv('d', 'Dodi', false), rv('e', 'Edo', false)];
let kit: Kit;
beforeEach(() => { kit = setupKit({ '/api/reviews': { reviews: REVIEWS } }); });
afterEach(() => kit.cleanup());
const tab = <ReviewsTab creds="x" />;
const L = { label: 'Ulasan' };
const table = () => document.querySelector('[role="table"][aria-label="Daftar ulasan"]');
const rowOf = (name: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(name))!;
const selectAll = () => document.querySelector<HTMLButtonElement>('[aria-label="Pilih semua di halaman ini"]')!;
const calls = (method: string) => vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === method);
const confirmDelete = () => click([...document.querySelectorAll('button')].filter(b => /hapus/i.test(b.textContent ?? '')).pop()!);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });

describe('Ulasan: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per ulasan', async () => {
    await kit.show(tab, L);
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Pilih', 'Ulasan', 'Rating', 'Status', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(5);
    expect(rowTexts()[0]).toContain('komentar panjang Ani');
    expect(rowOf('Ani').querySelector('[aria-label="Rating 2 dari 5"]')).not.toBeNull();
  });
  it('baris mengikuti filter sidebar', async () => {
    await kit.show(tab, L);
    await click(sec('approved'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(2);
    await click(sec('pending'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(3);
  });
  it('Setujui / Sembunyikan per baris mengirim PATCH untuk ulasan itu', async () => {
    await kit.show(tab, L);
    await click([...rowOf('Ani').querySelectorAll('button')].find(b => /setujui/i.test(b.textContent ?? ''))!);
    await click([...rowOf('Bima').querySelectorAll('button')].find(b => /sembunyikan/i.test(b.textContent ?? ''))!);
    const p = calls('PATCH');
    expect(p.map(c => String(c[0]))).toEqual(['/api/reviews/a', '/api/reviews/b']);
    expect(JSON.parse((p[0][1] as RequestInit).body as string)).toEqual({ approved: true });
    expect(JSON.parse((p[1][1] as RequestInit).body as string)).toEqual({ approved: false });
  });
  it('hapus per baris mengirim DELETE untuk ulasan itu saja', async () => {
    await kit.show(tab, L);
    await click(rowOf('Cici').querySelector('[aria-label="Hapus ulasan Cici"]')!);
    await confirmDelete(); await settle();
    expect(calls('DELETE').map(c => String(c[0]))).toEqual(['/api/reviews/c']);
  });
  it('pilih semua + hapus massal = seleksi ∩ terfilter', async () => {
    await kit.show(tab, L);
    await click(selectAll());
    expect(document.body.textContent).toContain('5 dipilih');
    await click(sec('approved'));
    expect(document.body.textContent).not.toContain('dipilih');
    await click(selectAll());
    expect(document.body.textContent).toContain('2 dipilih');
    const bar = [...document.querySelectorAll('button')].find(b => /^hapus$/i.test(b.textContent?.trim() ?? ''))!;
    await click(bar); await confirmDelete(); await settle();
    expect(calls('DELETE').map(c => String(c[0])).sort()).toEqual(['/api/reviews/b', '/api/reviews/c']);
  });
  it('Klasik (tanpa chrome): tanpa .fl-list', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('komentar panjang Ani');
    expect(document.querySelector('[aria-label="Pilih semua di halaman ini"]')).toBeNull();
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:reviews', 'card');
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('komentar panjang Bima');
  });
  it('a11y: aria-rowcount, checkbox berlabel unik, kolom aksi punya label sr-only', async () => {
    await kit.show(tab, L);
    expect(table()!.getAttribute('aria-rowcount')).toBe('6');
    const labels = [...table()!.querySelectorAll('.fl-row [aria-label^="Pilih "]')].map(b => b.getAttribute('aria-label'));
    expect(new Set(labels).size).toBe(5);
    const heads = [...table()!.querySelectorAll('[role="columnheader"]')];
    expect(heads[heads.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
  });
  it('lebar sempit: nama, tanggal-sel utama, isi, rating, status, aksi tetap terlihat tanpa sel fl-hide-*', async () => {
    await kit.show(tab, { ...L, width: 420 });
    const row = rowOf('Ani');
    expect([...row.querySelectorAll('[role="cell"]')].some(c => c.className.includes('fl-hide-'))).toBe(false);
    const t = row.textContent ?? '';
    for (const x of ['Ani', 'komentar panjang Ani', 'Menunggu', 'Setujui']) expect(t).toContain(x);
    expect(row.querySelector('[aria-label="Rating 2 dari 5"]')).not.toBeNull();
    expect(row.querySelector('[aria-label="Hapus ulasan Ani"]')).not.toBeNull();
  });
});
