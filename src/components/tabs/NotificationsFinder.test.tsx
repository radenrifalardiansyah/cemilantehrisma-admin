// @vitest-environment jsdom
// Notifikasi: daftar Finder/Explorer di jendela berchrome (tampilan Tabel); Klasik/Kartu tetap markup lama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NotificationsTab from '@/components/tabs/NotificationsTab';
import { setupKit, click, sec, rowTexts, type Kit } from '@/components/tabs/sectionTestKit';

const nt = (id: string, title: string, read: boolean, link: string | null = null) => ({ id, type: 'order_new', title, message: `pesan ${title}`, link, entityCollection: null, entityId: null, actorUsername: 'sys', actorRole: 'kasir', readBy: read ? ['rifal'] : [], createdAt: null });
const NOTIFS = [nt('1', 'Satu', false, '/pesanan/1'), nt('2', 'Dua', true), nt('3', 'Tiga', false), nt('4', 'Empat', true), nt('5', 'Lima', true)];
vi.mock('@/components/NotificationsProvider', () => ({ useNotifications: () => ({ notifications: NOTIFS, loading: false, hasMore: false, loadMore: vi.fn() }) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

let kit: Kit;
beforeEach(() => { kit = setupKit({}); });
afterEach(() => kit.cleanup());
const onOpen = vi.fn();
const tab = <NotificationsTab creds="x" username="rifal" onOpenNotification={onOpen} />;
const L = { label: 'Notifikasi' };
const table = () => document.querySelector('[role="table"][aria-label="Daftar notifikasi"]');
const rowOf = (name: string) => [...document.querySelectorAll('.fl-row')].find(r => r.textContent?.includes(name))!;

describe('Notifikasi: daftar Finder/Explorer', () => {
  it('role=table, header kolom, satu baris per notifikasi', async () => {
    await kit.show(tab, L);
    const t = table()!;
    expect(t).not.toBeNull();
    expect([...t.querySelectorAll('[role="columnheader"]')].map(h => h.textContent)).toEqual(['Status baca', 'No', 'Notifikasi', 'Waktu', 'Aksi']);
    expect(t.querySelectorAll('.fl-row')).toHaveLength(5);
    expect(rowTexts()[0]).toContain('pesan Satu');
  });
  it('baris mengikuti filter sidebar', async () => {
    await kit.show(tab, L);
    await click(sec('unread'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(2);
    await click(sec('read'));
    expect(table()!.querySelectorAll('.fl-row')).toHaveLength(3);
  });
  it('status baca terbaca teks (sr-only), jenis dan waktu tampil di baris', async () => {
    await kit.show(tab, L);
    expect(rowOf('Satu').textContent).toContain('Belum dibaca');
    expect(rowOf('Dua').textContent).toContain('Sudah dibaca');
    expect(rowOf('Satu').textContent).toContain('Pesanan');
  });
  it('tombol detail: PATCH baca hanya untuk yang belum dibaca, detail terbuka, tombol tujuan memanggil handler', async () => {
    await kit.show(tab, L);
    await click(rowOf('Satu').querySelector('[aria-label="Lihat detail Satu"]')!);
    const patches = vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'PATCH').map(c => String(c[0]));
    expect(patches).toEqual(['/api/notifications/1/read']);
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(1);
    expect(document.querySelector('.fl-detail')!.textContent).toContain('sys (kasir)');
    await click([...document.querySelectorAll('.fl-detail button')].find(b => /lihat/i.test(b.textContent ?? ''))!);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }));
    await click(rowOf('Dua').querySelector('[aria-label="Lihat detail Dua"]')!);
    expect(vi.mocked(fetch).mock.calls.filter(c => (c[1] as RequestInit | undefined)?.method === 'PATCH')).toHaveLength(1);
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(1);
    await click(rowOf('Dua').querySelector('[aria-label="Tutup detail Dua"]')!);
    expect(document.querySelectorAll('.fl-detail')).toHaveLength(0);
  });
  it('Klasik (tanpa chrome): tanpa .fl-list', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('pesan Satu');
  });
  it('tampilan Kartu: tanpa .fl-list', async () => {
    localStorage.setItem('viewMode:notifications', 'card');
    await kit.show(tab, L);
    expect(document.querySelector('.fl-list')).toBeNull();
    expect(document.body.textContent).toContain('pesan Dua');
  });
  it('a11y: aria-rowcount dan kolom aksi punya label sr-only', async () => {
    await kit.show(tab, L);
    expect(table()!.getAttribute('aria-rowcount')).toBe('6');
    const heads = [...table()!.querySelectorAll('[role="columnheader"]')];
    expect(heads[heads.length - 1].querySelector('.dsk-sr')!.textContent).toBe('Aksi');
  });
  it('lebar sempit: status, jenis, judul, pesan, waktu-kolom, aksi tanpa sel fl-hide-*', async () => {
    await kit.show(tab, { ...L, width: 420 });
    const row = rowOf('Satu');
    // Hanya kolom nomor urut (dekoratif) yang boleh hilang di lebar sempit.
    expect([...row.querySelectorAll('[role="cell"]')].filter(c => c.className.includes('fl-hide-')).every(c => /^\d+$/.test(c.textContent ?? ''))).toBe(true);
    for (const x of ['Belum dibaca', 'Pesanan', 'Satu', 'pesan Satu']) expect(row.textContent).toContain(x);
    expect(row.querySelector('[aria-label="Lihat detail Satu"]')).not.toBeNull();
  });
});
