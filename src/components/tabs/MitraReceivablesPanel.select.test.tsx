// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('@/components/Toast', () => ({ useToast: () => ({ success: () => {}, error: () => {} }) }));

import MitraReceivablesPanel from './MitraReceivablesPanel';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item = (recapId: string, locationId: string, locationName: string) => ({
  recapId, locationId, locationName, date: '2026-12-01', total: 10_000, paid: 0, dueDate: null, walletId: null, invoice: null,
  remaining: 10_000, state: 'belum_lunas', dueStatus: 'none', dueDays: 0, ageDays: 1,
});
let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ mitras: [{ items: [item('r1', 'L1', 'Mitra A'), item('r2', 'L2', 'Mitra B')] }] }) })));
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const btn = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const click = async (el: Element) => { await act(async () => { (el as HTMLElement).click(); }); };
// Bar aksi massal: '<n> mitra · Rp…' di dalam .bulk-action-bar (null = bar tidak tampil).
const bulkText = () => document.querySelector('.bulk-action-bar')?.textContent?.match(/(\d+) mitra/)?.[1] ?? null;

describe('Piutang Mitra: centang', () => {
  it('Pilih semua lalu klik lagi → semua tercentang lalu kosong lagi', async () => {
    await act(async () => { root.render(<MitraReceivablesPanel creds="x" canEdit onChanged={() => {}} />); });
    const all = btn('Pilih semua mitra di halaman ini');
    await click(all);
    expect(bulkText()).toBe('2');
    await click(btn('Pilih semua mitra di halaman ini'));
    expect(bulkText()).toBeNull();
  });

  it('klik teks "Pilih semua" juga bolak-balik', async () => {
    await act(async () => { root.render(<MitraReceivablesPanel creds="x" canEdit onChanged={() => {}} />); });
    // Tidak ada <label> pembungkus (Safari: klik ganda lewat label); teksnya punya handler sendiri.
    expect([...host.querySelectorAll('label')].some(l => l.textContent?.includes('Pilih semua'))).toBe(false);
    const text = [...host.querySelectorAll('span')].find(el => el.textContent === 'Pilih semua')!;
    await click(text);
    expect(bulkText()).toBe('2');
    await click(text);
    expect(bulkText()).toBeNull();
  });

  it('ikon centang tidak bisa jadi target klik (pointer-events none)', async () => {
    await act(async () => { root.render(<MitraReceivablesPanel creds="x" canEdit onChanged={() => {}} />); });
    await click(btn('Pilih semua mitra di halaman ini'));
    const svg = btn('Pilih semua mitra di halaman ini').querySelector('svg')!;
    expect(svg.style.pointerEvents).toBe('none');
  });

  it('centang per baris bisa dilepas setelah pilih semua', async () => {
    await act(async () => { root.render(<MitraReceivablesPanel creds="x" canEdit onChanged={() => {}} />); });
    await click(btn('Pilih semua mitra di halaman ini'));
    await click(btn('Pilih mitra Mitra A'));
    expect(bulkText()).toBe('1');
  });
});

describe('Piutang Mitra: nomor invoice di baris', () => {
  it('nomor invoice tampil tanpa membuka detail', async () => {
    const billed = { ...item('r9', 'L1', 'Mitra A'), invoice: { id: 'I1', no: 'INV-MA-20261223', date: '2026-12-23', note: '' } };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ mitras: [{ items: [billed, item('r2', 'L2', 'Mitra B')] }] }) })));
    await act(async () => { root.render(<MitraReceivablesPanel creds="x" canEdit onChanged={() => {}} />); });
    expect(host.textContent).toContain('INV-MA-20261223');
    expect(host.textContent).toContain('23 Des 2026');
  });
});

describe('Piutang Mitra: WA hanya untuk rekap Ditagihkan', () => {
  it('tombol WA nonaktif bila mitra belum punya rekap Ditagihkan', async () => {
    const billed = { ...item('r9', 'L1', 'Mitra A'), invoice: { id: 'I1', no: 'INV-1', date: '2026-12-23', note: '' } };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ mitras: [{ items: [billed, item('r2', 'L2', 'Mitra B')] }] }) })));
    await act(async () => { root.render(<MitraReceivablesPanel creds="x" canEdit onChanged={() => {}} />); });
    expect(btn('Kirim tagihan WA Mitra A').disabled).toBe(false);
    expect(btn('Kirim tagihan WA Mitra B').disabled).toBe(true);
    // WA terpisah rekap belum ditagih hanya untuk mitra yang punya rekap belum ditagih.
    expect(host.querySelector('button[aria-label="Kirim rekap belum ditagih WA Mitra A"]')).toBeNull();
    expect(btn('Kirim rekap belum ditagih WA Mitra B').disabled).toBe(false);
  });

  it('WA belum ditagih mengirim scope unbilled', async () => {
    const fetchMock = vi.fn(async (url: string) => url.includes('/receivables/wa')
      ? { ok: true, json: async () => ({ messages: [{ phone: '0812', text: 'x', locationName: 'Mitra B' }], summary: '' }) }
      : { ok: true, json: async () => ({ mitras: [{ items: [item('r2', 'L2', 'Mitra B')] }] }) });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('open', vi.fn(() => ({ location: { href: '' }, close: () => {} })));
    await act(async () => { root.render(<MitraReceivablesPanel creds="x" canEdit onChanged={() => {}} />); });
    await click(btn('Kirim rekap belum ditagih WA Mitra B'));
    const call = fetchMock.mock.calls.find(c => String(c[0]).includes('/receivables/wa'))!;
    expect(JSON.parse(String((call as unknown as [string, { body: string }])[1].body))).toEqual({ locationIds: ['L2'], scope: 'unbilled' });
  });
});
