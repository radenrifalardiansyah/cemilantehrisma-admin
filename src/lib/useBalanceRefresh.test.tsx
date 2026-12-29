// @vitest-environment jsdom
// Hook NYATA useWallets/useWalletBalances + useBalanceRefresh dengan fetch di-mock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { activeWalletOptions, useWalletBalances, useWallets } from './useWallets';
import { BALANCE_FOCUS_STALE_MS, balanceText, useBalanceRefresh } from './useBalanceRefresh';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let server = { ok: true, saldo: 1_000_000 };
let calls = 0;
function Form({ open }: { open: boolean }) {
  const wallets = useWallets('x');
  const [balances, refetch] = useWalletBalances('x', wallets);
  useBalanceRefresh(open, refetch);
  return <span id="out">{activeWalletOptions(wallets, balances)[0]?.sublabel}</span>;
}

let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  server = { ok: true, saldo: 1_000_000 }; calls = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/wallets') return { ok: true, json: async () => ({ wallets: [{ id: 'w1', name: 'Kas', isActive: true }] }) };
    calls++;
    const { ok, saldo } = server;
    return { ok, json: async () => ({ balances: { w1: saldo } }) };
  }));
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const show = (open: boolean) => act(async () => { root.render(<Form open={open} />); await vi.advanceTimersByTimeAsync(50); });
const awayAndBack = (ms: number) => act(async () => {
  window.dispatchEvent(new Event('blur'));
  await vi.advanceTimersByTimeAsync(ms);
  window.dispatchEvent(new Event('focus'));
  await vi.advanceTimersByTimeAsync(50);
});
const text = () => document.getElementById('out')!.textContent!.replace(/\s/g, '');

describe('useBalanceRefresh', () => {
  it('form dibuka: tepat satu muat ulang dan saldo terbaru tampil', async () => {
    await show(false);
    expect(calls).toBe(1);
    server.saldo = 800_000; // transaksi di tab / perangkat lain
    await show(true);
    expect(calls).toBe(2);
    expect(text()).toContain('800.000');
    await show(true); await show(false);
    expect(calls).toBe(2);
  });

  it('sudah terbuka saat mount (Kasir): tidak ada fetch tambahan', async () => {
    await show(true);
    expect(calls).toBe(1);
  });

  it('kembali ke layar: muat ulang hanya bila form terbuka dan saldo sudah basi', async () => {
    await show(true);
    await awayAndBack(1_000);
    expect(calls).toBe(1);
    await awayAndBack(BALANCE_FOCUS_STALE_MS);
    expect(calls).toBe(2);
    await show(false);
    await awayAndBack(BALANCE_FOCUS_STALE_MS);
    expect(calls).toBe(2);
  });

  it('muat ulang gagal: saldo terakhir dipertahankan, bukan Rp0', async () => {
    await show(false);
    server.ok = false;
    await show(true);
    expect(calls).toBe(2);
    expect(text()).toContain('1.000.000');
  });

  it('saldo belum termuat ditulis "memuat…", saldo 0 tetap Rp0', () => {
    expect(balanceText({}, 'w1')).toBe('memuat…');
    expect(balanceText({ w1: 0 }, 'w1')).toMatch(/Rp\s?0/);
  });
});
