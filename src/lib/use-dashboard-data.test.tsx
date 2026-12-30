// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useDashboardShared, useDashboardSummary } from './use-dashboard-data';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
type Res = { ok: boolean; status: number; json: () => Promise<unknown> };
let pending: { url: string; resolve: (r: Res) => void }[] = [];
let shared: ReturnType<typeof useDashboardShared>; let sum: ReturnType<typeof useDashboardSummary>;
let host: HTMLDivElement; let root: Root;
function Probe() {
  const a = useDashboardShared('x'); const b = useDashboardSummary('x');
  // eslint-disable-next-line react-hooks/globals
  shared = a; sum = b;
  return null;
}
const answer = (p: (typeof pending)[number], body: unknown, ok = true) => act(async () => { p.resolve({ ok, status: ok ? 200 : 500, json: async () => body }); });
beforeEach(async () => {
  pending = [];
  vi.stubGlobal('fetch', vi.fn((url: string) => new Promise(resolve => { pending.push({ url, resolve }); })));
  host = document.createElement('div'); root = createRoot(host);
  await act(async () => { root.render(<Probe />); });
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); });

describe('use-dashboard-data', () => {
  it('respons periode lama yang terlambat tidak menimpa periode baru', async () => {
    await act(async () => { void sum.loadSummary({ from: 'a', to: 'a' }); });
    await act(async () => { void sum.loadSummary({ from: 'b', to: 'b' }); });
    const [oldO, , newO] = pending;
    await answer(newO, { orders: [{ customerName: 'baru', total: 1 }] });
    await answer(oldO, { orders: [{ customerName: 'lama', total: 1 }] });
    expect(sum.sumOrders?.[0].customerName).toBe('baru');
  });

  it('muat ulang gagal: data terakhir bertahan', async () => {
    await act(async () => { void shared.fetchDash(); });
    await answer(pending[0], { products: [{ id: 'p' }] });
    pending = [];
    await act(async () => { void shared.fetchDash(); });
    await answer(pending[0], {}, false);
    expect(shared.productCount).toBe(1);
    expect(shared.productsLoading).toBe(false);
  });

  it('logout: data dikosongkan dan respons yang masih berjalan diabaikan', async () => {
    await act(async () => { void shared.fetchDash(); void sum.loadSummary({ from: 'a', to: 'a' }); });
    await act(async () => { shared.resetDash(); sum.resetSummary(); });
    for (const p of pending) await answer(p, { products: [{ id: 'p' }], customers: [{ id: 'c' }], resellers: [], categories: [], banks: [], materials: [], orders: [{}] });
    expect(shared.productCount).toBeNull();
    expect(shared.customerList).toEqual([]);
    expect(sum.sumOrders).toBeNull();
  });
});
