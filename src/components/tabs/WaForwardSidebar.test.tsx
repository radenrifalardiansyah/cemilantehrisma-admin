// @vitest-environment jsdom
// Teruskan Stok WA (menu wa-forward): sidebar jendela berisi tautan lompat ke tiap kartu. Murni navigasi; Klasik/tanpa chrome tidak berubah.
import { afterEach, describe, expect, it, vi } from 'vitest';
import WaForwardTab from '@/components/tabs/WaForwardTab';
import { SECTION_TAB_IDS } from '@/components/desktop/section-tabs';
import { setupKit, click, sec, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const overview = (state: string) => ({
  settings: { enabled: false, targetJid: null, keywords: [], excludeKeywords: [], maxPerHour: 60, resyncRequested: false },
  worker: { online: true, desired: true, state, lastSeen: null },
  groups: [], links: [], locations: [{ id: 'l1', name: 'Mitra Satu', code: 'M1' }],
});
const routes = (state: string) => ({
  '/api/wa-forward': overview(state), '/api/wa-forward/events': { events: [] }, '/api/wa-forward/log': { logs: [] }, '/api/wa-forward/qr': { qr: null },
});
const L = { tab: 'wa-forward', label: 'Teruskan Stok WA' };
const ui = (can = true) => <WaForwardTab creds="x" can={() => can} />;
const ids = () => [...document.querySelectorAll('[data-sec]')].map(b => b.getAttribute('data-sec'));
const card = (id: string) => document.querySelector<HTMLElement>(`[data-wa-sec="${id}"]`)!;

let kit: Kit | undefined;
const mount = async (state = 'open', opts: Parameters<Kit['show']>[1] = L, can = true) => { kit = setupKit(routes(state)); await kit.show(ui(can), opts); };
afterEach(() => { kit?.cleanup(); kit = undefined; vi.restoreAllMocks(); });

describe('Teruskan Stok WA: sidebar', () => {
  it('terdaftar di SECTION_TAB_IDS', () => { expect(SECTION_TAB_IDS.has('wa-forward')).toBe(true); });
  it('sidebar bagian terdaftar (bukan daftar menu), tanpa item QR bila worker tidak menunggu scan', async () => {
    await mount();
    expect(document.querySelector('nav[aria-label="Bagian Teruskan Stok WA"]')).not.toBeNull();
    expect(document.querySelector('[data-menu-tab]')).toBeNull();
    expect(ids()).toEqual(['status', 'pengaturan', 'grup-mitra', 'log-worker', 'riwayat']);
    expect(sec('status').getAttribute('aria-current')).toBeTruthy();
  });
  it('item QR muncul bersyarat saat worker menunggu scan (dan kartunya ada)', async () => {
    await mount('qr');
    expect(ids()).toEqual(['status', 'qr', 'pengaturan', 'grup-mitra', 'log-worker', 'riwayat']);
    expect(card('qr')).not.toBeNull();
  });
  it('tanpa hak edit: QR tidak ditampilkan dan itemnya tidak ada', async () => {
    await mount('qr', L, false);
    expect(ids()).not.toContain('qr');
    expect(card('qr')).toBeNull();
  });
  it('klik item memanggil scrollIntoView pada kartu yang benar dan menandai item aktif', async () => {
    await mount();
    const calls: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { calls.push(this); };
    await click(sec('grup-mitra'));
    expect(calls).toEqual([card('grup-mitra')]);
    expect(sec('grup-mitra').getAttribute('aria-current')).toBeTruthy();
    expect(sec('status').getAttribute('aria-current')).toBeFalsy();
    await click(sec('riwayat'));
    expect(calls[1]).toBe(card('riwayat'));
  });
  it('semua kartu tetap tampil (tidak ada yang disembunyikan)', async () => {
    await mount();
    for (const id of ['status', 'pengaturan', 'grup-mitra', 'log-worker', 'riwayat']) expect(card(id)).not.toBeNull();
  });
  it('Klasik/tanpa chrome: tanpa sidebar, kartu sama', async () => {
    await mount('open', { ...L, chrome: false });
    expect(document.querySelector('[data-sec]')).toBeNull();
    expect(document.querySelectorAll('[data-wa-sec]').length).toBe(5);
  });
});
