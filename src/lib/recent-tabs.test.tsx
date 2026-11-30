// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MAX_RECENT, RECENT_EVENT, formatAgo, parseRecentTabs, readRecentTabs, recentTabsKey, recordRecentTab, useRecentTabs } from './recent-tabs';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const NOW = Date.UTC(2026, 10, 26, 5, 0, 0);   // 26 Nov 2026 12:00 WIB
const MIN = 60_000, H = 3_600_000, D = 86_400_000;

describe('formatAgo', () => {
  it.each([
    [0, 'baru saja'], [30_000, 'baru saja'], [59_999, 'baru saja'], [-5000, 'baru saja'],
    [MIN, '1 menit lalu'], [5 * MIN, '5 menit lalu'], [59 * MIN, '59 menit lalu'],
    [H, '1 jam lalu'], [3 * H, '3 jam lalu'], [23 * H, '23 jam lalu'],
    [25 * H, 'kemarin'], [36 * H, 'kemarin'],
    [2 * D, '2 hari lalu'], [3 * D, '3 hari lalu'], [30 * D, '30 hari lalu'],
    [31 * D, '26 Okt 2026'], [200 * D, '10 Mei 2026'],
  ])('selisih %i ms -> %s', (diff, out) => { expect(formatAgo(NOW - diff, NOW)).toBe(out); });
  it('hari dihitung di WIB (lewat tengah malam WIB menjadi hari berikutnya); ts tidak valid -> baru saja', () => {
    const now = Date.UTC(2026, 10, 26, 17, 10);   // 27 Nov 00:10 WIB
    const ts = Date.UTC(2026, 10, 26, 16, 50);    // 26 Nov 23:50 WIB
    expect(formatAgo(ts, now)).toBe('20 menit lalu');
    expect(formatAgo(Date.UTC(2026, 10, 25, 16, 50), now)).toBe('2 hari lalu');   // 25 Nov 23:50 WIB dilihat 27 Nov 00:10 WIB: dua hari kalender
    expect(formatAgo(Date.UTC(2026, 10, 26, 10, 0), Date.UTC(2026, 10, 27, 10, 0))).toBe('kemarin');
    expect(formatAgo(NaN, NOW)).toBe('baru saja');
  });
});

describe('parseRecentTabs', () => {
  it('urut terbaru dulu, unik per tab (terbaru menang), maks 8, hanya tab berjendela dikenal dan ts masuk akal', () => {
    const tabs = ['dashboard', 'orders', 'products', 'wallets', 'income', 'expenses', 'pos', 'consignment', 'stock', 'users'];
    const raw = tabs.map((tab, i) => ({ tab, ts: NOW - i * MIN }));
    const out = parseRecentTabs(raw, NOW);
    expect(out).toHaveLength(MAX_RECENT);
    expect(out.map(r => r.tab)).toEqual(tabs.slice(0, MAX_RECENT));
    expect(parseRecentTabs([{ tab: 'orders', ts: NOW - H }, { tab: 'orders', ts: NOW - MIN }], NOW)).toEqual([{ tab: 'orders', ts: NOW - MIN }]);
    expect(parseRecentTabs([{ tab: 'orders', ts: NOW - 5 * MIN }, { tab: 'dashboard', ts: NOW - MIN }], NOW).map(r => r.tab)).toEqual(['dashboard', 'orders']);
  });
  it('membuang id asing, ts tak masuk akal (0, negatif, NaN, string, jauh di masa depan, sebelum 2000), entri bukan objek', () => {
    const bad = [{ tab: 'bukan-tab', ts: NOW }, { tab: 'orders', ts: 0 }, { tab: 'orders', ts: -1 }, { tab: 'orders', ts: NaN }, { tab: 'orders', ts: '1' }, { tab: 'orders', ts: NOW + 10 * D },
      { tab: 'orders', ts: 1000 }, { tab: 5, ts: NOW }, null, 7, 'x', [], {}];
    expect(parseRecentTabs(bad, NOW)).toEqual([]);
    expect(parseRecentTabs([{ tab: 'orders', ts: NOW + H }], NOW)).toHaveLength(1);   // selisih jam kecil ditoleransi
  });
  it('bukan array / JSON rusak / string JSON -> aman', () => {
    for (const v of [null, undefined, 5, {}, '{rusak', 'x']) expect(parseRecentTabs(v, NOW)).toEqual([]);
    expect(parseRecentTabs(JSON.stringify([{ tab: 'orders', ts: NOW }]), NOW)).toEqual([{ tab: 'orders', ts: NOW }]);
  });
});

function mem(init: Record<string, string> = {}) { const m = new Map(Object.entries(init)); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; }

describe('recordRecentTab / readRecentTabs', () => {
  it('mencatat per pengguna, terbaru dulu, unik, maks 8; tab tak dikenal / tanpa pengguna diabaikan', () => {
    const st = mem();
    recordRecentTab('a', 'orders', NOW - 3 * MIN, st);
    recordRecentTab('a', 'dashboard', NOW - 2 * MIN, st);
    recordRecentTab('a', 'orders', NOW - MIN, st);
    expect(readRecentTabs('a', st, NOW)).toEqual([{ tab: 'orders', ts: NOW - MIN }, { tab: 'dashboard', ts: NOW - 2 * MIN }]);
    expect(readRecentTabs('b', st, NOW)).toEqual([]);
    recordRecentTab('a', 'bukan-tab', NOW, st); recordRecentTab(undefined, 'orders', NOW, st); recordRecentTab('', 'orders', NOW, st);
    expect(readRecentTabs('a', st, NOW)).toHaveLength(2);
    expect(st.m.has(recentTabsKey('b'))).toBe(false);
    for (const t of ['products', 'wallets', 'income', 'expenses', 'pos', 'consignment', 'stock', 'users']) recordRecentTab('a', t, NOW, st);
    expect(readRecentTabs('a', st, NOW + 1)).toHaveLength(MAX_RECENT);
  });
  it('storage melempar atau data rusak tidak membuat galat', () => {
    const bad = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(readRecentTabs('a', bad)).toEqual([]);
    expect(() => recordRecentTab('a', 'orders', NOW, bad)).not.toThrow();
    expect(readRecentTabs('a', mem({ [recentTabsKey('a')]: '{rusak' }), NOW)).toEqual([]);
    expect(readRecentTabs('a', null)).toEqual([]);
  });
});

let api: ReturnType<typeof useRecentTabs>;
let host: HTMLDivElement; let root: Root;
function Probe({ user }: { user: string | undefined }) { const v = useRecentTabs(user); useEffect(() => { api = v; }); return null; }
beforeEach(() => { localStorage.clear(); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

describe('useRecentTabs', () => {
  it('memuat ulang saat tab dicatat dari komponen lain (event kustom) dan saat tab browser lain menulis (event storage); per pengguna', () => {
    act(() => root.render(<Probe user="u" />));
    expect(api.recent).toEqual([]);
    act(() => recordRecentTab('u', 'orders'));                         // pemanggil lain (DesktopShell)
    expect(api.recent.map(r => r.tab)).toEqual(['orders']);
    act(() => api.record('dashboard'));
    expect(api.recent.map(r => r.tab)).toEqual(['dashboard', 'orders']);
    act(() => { localStorage.setItem(recentTabsKey('u'), JSON.stringify([{ tab: 'users', ts: Date.now() }])); window.dispatchEvent(new Event('storage')); });
    expect(api.recent.map(r => r.tab)).toEqual(['users']);
    act(() => root.render(<Probe user="lain" />));
    expect(api.recent).toEqual([]);
    act(() => root.render(<Probe user={undefined} />));
    expect(api.recent).toEqual([]);
    act(() => api.record('orders'));                                    // tanpa pengguna: tidak mencatat
    expect(localStorage.getItem(recentTabsKey('undefined'))).toBeNull();
  });
  it('snapshot stabil (referensi sama) selama isi storage tidak berubah; RECENT_EVENT diekspor', () => {
    act(() => root.render(<Probe user="u" />));
    act(() => recordRecentTab('u', 'orders'));
    const a = api.recent;
    act(() => { window.dispatchEvent(new Event(RECENT_EVENT)); });
    expect(api.recent).toBe(a);
  });
});
