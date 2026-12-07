// @vitest-environment jsdom
// Notifikasi: filter Semua/Belum dibaca/Sudah dibaca di sidebar jendela (murni klien atas data provider; tanpa baca Firestore). Tab NYATA di WindowFrame.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NotificationsTab from '@/components/tabs/NotificationsTab';
import { setupKit, click, sec, secLabel, type Kit } from '@/components/tabs/sectionTestKit';

const nt = (id: string, title: string, read: boolean) => ({ id, type: 'system', title, message: `pesan ${title}`, link: null, entityCollection: null, entityId: null, actorUsername: 'sys', actorRole: 'sys', readBy: read ? ['rifal'] : [], createdAt: null });
const NOTIFS = [nt('1', 'Satu', false), nt('2', 'Dua', true), nt('3', 'Tiga', false), nt('4', 'Empat', true), nt('5', 'Lima', true)];
vi.mock('@/components/NotificationsProvider', () => ({ useNotifications: () => ({ notifications: NOTIFS, loading: false, hasMore: false, loadMore: vi.fn() }) }));
vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

let kit: Kit;
beforeEach(() => { kit = setupKit({}); });
afterEach(() => kit.cleanup());
const tab = <NotificationsTab creds="x" username="rifal" onOpenNotification={() => {}} />;
const L = { label: 'Notifikasi' };
const text = () => document.body.textContent ?? '';
const shown = () => ['Satu', 'Dua', 'Tiga', 'Empat', 'Lima'].filter(n => text().includes(`pesan ${n}`));
const pill = (label: string) => [...document.querySelectorAll('button')].find(b => b.textContent === label && !b.closest('nav'));

describe('Notifikasi: sidebar jendela', () => {
  it('berisi Semua/Belum dibaca/Sudah dibaca dengan jumlah dari data; pill header disembunyikan', async () => {
    await kit.show(tab, L);
    expect(document.querySelector('nav[aria-label="Filter Notifikasi"]')).not.toBeNull();
    expect(secLabel('all')).toBe('Semua notifikasi, 5');
    expect(secLabel('unread')).toBe('Belum dibaca, 2');
    expect(secLabel('read')).toBe('Sudah dibaca, 3');
    expect(pill('Belum dibaca')).toBeUndefined();
  });
  it('klik memfilter; chip, judul, status; x menghapus; tidak ada fetch tambahan', async () => {
    await kit.show(tab, L);
    const calls = vi.mocked(fetch).mock.calls.length;
    await click(sec('unread'));
    expect(shown()).toEqual(['Satu', 'Tiga']);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Belum dibaca');
    expect(document.querySelector('.dsk-title')!.textContent).toBe('Notifikasi / Belum dibaca');
    expect(document.querySelector('.dsk-status')!.textContent).toContain('2 dari 5 notifikasi');
    await click(sec('read'));
    expect(shown()).toEqual(['Dua', 'Empat', 'Lima']);
    await click(document.querySelector('.dsk-chip button')!);
    expect(shown()).toHaveLength(5);
    expect(vi.mocked(fetch).mock.calls.length).toBe(calls);
  });
  it('Klasik: pill header ada, tanpa sidebar/chip', async () => {
    await kit.show(tab, { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelector('.dsk-chip')).toBeNull();
    expect(pill('Belum dibaca')).toBeTruthy();
    expect(shown()).toHaveLength(5);
  });
  it('sidebar tersembunyi (600px): pill tampil lagi dan berfungsi', async () => {
    await kit.show(tab, { ...L, width: 600 });
    expect(document.querySelector('nav')).toBeNull();
    await click(pill('Sudah dibaca')!);
    expect(shown()).toEqual(['Dua', 'Empat', 'Lima']);
    expect(document.querySelector('.dsk-chip')!.textContent).toContain('Filter: Sudah dibaca');
  });
});
