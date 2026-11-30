// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DataSyncProvider, useBumpData, type DataDomain } from '@/lib/data-sync';
import { useAgenda, AGENDA_POLL_MS } from './use-agenda';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement; let root: Root;
let calls: string[]; let respond: (url: string) => Promise<unknown>;
const ITEM = (title: string) => ({ date: '2026-11-20', kind: 'receivable', title, amount: 100, tab: 'consignment', overdue: false });
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  calls = [];
  respond = async () => ({ ok: true, json: async () => ({ sections: { agenda: { items: [ITEM('Piutang A')] } } }) });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => { calls.push(url); return respond(url); }));
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function H({ from, to, active = true }: { from: string; to: string; active?: boolean }) {
  const a = useAgenda(from, to, active, 'tok');
  return <i id="o" data-status={a.status} data-failed={String(a.failed)} data-titles={a.items.map(i => i.title).join('|')} />;
}
const out = () => { const d = document.getElementById('o')!.dataset; return { status: d.status, failed: d.failed, titles: d.titles }; };
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const mount = async (ui: ReactNode) => { await act(async () => { root.render(ui); }); await flush(); };
const M = { from: '2026-11-01', to: '2026-11-30' };

describe('useAgenda', () => {
  it('memuat segera dengan from/to di query dan header auth; status loading lalu ok', async () => {
    let release!: () => void;
    respond = () => new Promise(res => { release = () => res({ ok: true, json: async () => ({ sections: { agenda: { items: [ITEM('Piutang A')] } } }) }); });
    await act(async () => { root.render(<H {...M} />); });
    expect(out().status).toBe('loading');
    await act(async () => { release(); await vi.advanceTimersByTimeAsync(0); });
    expect(out()).toEqual({ status: 'ok', failed: 'false', titles: 'Piutang A' });
    expect(calls).toEqual(['/api/widgets/summary?sections=agenda&from=2026-11-01&to=2026-11-30']);
    expect(vi.mocked(fetch).mock.calls[0][1]).toMatchObject({ headers: { 'x-admin-auth': 'tok' } });
  });

  it('polling 5 menit hanya saat active; berhenti saat active=false', async () => {
    await mount(<H {...M} />);
    expect(calls).toHaveLength(1);
    await flush(AGENDA_POLL_MS - 1000);
    expect(calls).toHaveLength(1);
    await flush(1000);
    expect(calls).toHaveLength(2);
    await act(async () => { root.render(<H {...M} active={false} />); });
    await flush(AGENDA_POLL_MS * 3);
    expect(calls).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('from/to berubah: memuat segera, data rentang lama tidak ditampilkan untuk rentang baru, hasil usang diabaikan', async () => {
    let releaseOld!: () => void;
    let n = 0;
    respond = (url: string) => {
      n++;
      if (n === 1) return new Promise(res => { releaseOld = () => res({ ok: true, json: async () => ({ sections: { agenda: { items: [ITEM('LAMA')] } } }) }); });
      return Promise.resolve({ ok: true, json: async () => ({ sections: { agenda: { items: [ITEM(url.includes('2026-12') ? 'Desember' : 'x')] } } }) });
    };
    await mount(<H {...M} />);                                   // permintaan 1 tertahan
    await act(async () => { root.render(<H from="2026-12-01" to="2026-12-31" />); });
    await flush();
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain('from=2026-12-01&to=2026-12-31');
    expect(out()).toEqual({ status: 'ok', failed: 'false', titles: 'Desember' });
    await act(async () => { releaseOld(); await vi.advanceTimersByTimeAsync(0); });   // yang lama tiba terlambat
    expect(out().titles).toBe('Desember');
  });

  it('rentang berganti saat permintaan baru belum tiba: items kosong dan status loading (bukan data rentang lama)', async () => {
    await mount(<H {...M} />);
    respond = () => new Promise(() => {});
    await act(async () => { root.render(<H from="2026-12-01" to="2026-12-31" />); });
    expect(out()).toMatchObject({ status: 'loading', titles: '' });
  });

  it('refresh gagal mempertahankan data lama (status ok, failed true); gagal sebelum ada data -> error', async () => {
    await mount(<H {...M} />);
    respond = async () => ({ ok: false, json: async () => ({}) });
    await flush(AGENDA_POLL_MS);
    expect(out()).toEqual({ status: 'ok', failed: 'true', titles: 'Piutang A' });
    act(() => root.unmount()); root = createRoot(host);
    await mount(<H {...M} />);
    expect(out()).toMatchObject({ status: 'error', titles: '' });
  });

  it('forbidden dan { error: true } dari server', async () => {
    respond = async () => ({ ok: true, json: async () => ({ sections: { agenda: { forbidden: true } } }) });
    await mount(<H {...M} />);
    expect(out()).toMatchObject({ status: 'forbidden', titles: '' });
    act(() => root.unmount()); root = createRoot(host);
    respond = async () => ({ ok: true, json: async () => ({ sections: { agenda: { error: true } } }) });
    await mount(<H {...M} />);
    expect(out().status).toBe('error');
  });

  it('tidak memuat bila tidak active', async () => {
    await mount(<H {...M} active={false} />);
    expect(calls).toHaveLength(0);
  });

  describe('data-sync', () => {
    function Bump({ domain }: { domain: DataDomain }) { const b = useBumpData(); return <button id="b" onClick={() => b(domain, 'tab-lain')}>b</button>; }
    const ui = (enabled: boolean, domain: DataDomain) => <DataSyncProvider enabled={enabled}><Bump domain={domain} /><H {...M} /></DataSyncProvider>;
    it.each(['consignment', 'procurement'] as DataDomain[])('bump %s memuat ulang sekali', async d => {
      await mount(ui(true, d));
      await act(async () => { document.getElementById('b')!.click(); });
      await flush(300);
      expect(calls).toHaveLength(2);
    });
    it('domain lain dan Klasik tidak memuat ulang', async () => {
      await mount(ui(true, 'customers'));
      await act(async () => { document.getElementById('b')!.click(); });
      await flush(300);
      expect(calls).toHaveLength(1);
      act(() => root.unmount()); root = createRoot(host); calls.length = 0;
      await mount(ui(false, 'consignment'));
      await act(async () => { document.getElementById('b')!.click(); });
      await flush(300);
      expect(calls).toHaveLength(1);
    });
  });
});
