// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useVisiblePolling } from './useVisiblePolling';
import { IDLE_AFTER_MS, resetUserActivityForTests } from './user-activity';
import { WindowVisibleContext } from '@/components/desktop/window-visible';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MS = 60_000;
let host: HTMLDivElement; let root: Root;
const setVis = (v: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
};
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

beforeEach(() => { vi.useFakeTimers(); setVis('visible'); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });

function Inner({ fn, dep, skipInitial }: { fn: () => void; dep: number; skipInitial?: boolean }) { useVisiblePolling(fn, MS, [dep], { skipInitial }); return null; }
function P({ fn, dep = 0, visible = true, skipInitial }: { fn: () => void; dep?: number; visible?: boolean; skipInitial?: boolean }) {
  return <WindowVisibleContext.Provider value={visible}><Inner fn={fn} dep={dep} skipInitial={skipInitial} /></WindowVisibleContext.Provider>;
}

describe('useVisiblePolling', () => {
  it('skipInitial: tidak jalan saat dibuka, jalan setelah satu interval; deps berubah tetap segera', async () => {
    const fn = vi.fn();
    await act(async () => root.render(<P fn={fn} skipInitial />));
    await flush(MS - 1);
    expect(fn).toHaveBeenCalledTimes(0);
    await flush(1);
    expect(fn).toHaveBeenCalledTimes(1);
    await act(async () => root.render(<P fn={fn} skipInitial dep={1} />));
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('skipInitial: dibuka saat tidak terlihat, lalu terlihat setelah interval lewat: memuat segera', async () => {
    const fn = vi.fn();
    await act(async () => root.render(<P fn={fn} skipInitial visible={false} />));
    await flush(MS + 1);
    expect(fn).toHaveBeenCalledTimes(0);
    await act(async () => root.render(<P fn={fn} skipInitial />));
    await flush();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('berjalan segera lalu tiap interval', async () => {
    const fn = vi.fn();
    await act(async () => root.render(<P fn={fn} />));
    expect(fn).toHaveBeenCalledTimes(1);
    await flush(MS * 2);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('tab tersembunyi: berhenti; terlihat lagi sebelum interval habis: TIDAK memuat segera, menunggu sisa waktunya', async () => {
    const fn = vi.fn();
    await act(async () => root.render(<P fn={fn} />));
    await act(async () => { setVis('hidden'); });
    await flush(20_000);
    await act(async () => { setVis('visible'); });
    expect(fn).toHaveBeenCalledTimes(1);
    await flush(MS - 20_000 - 1);
    expect(fn).toHaveBeenCalledTimes(1);
    await flush(1);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('terlihat lagi setelah interval lewat: memuat segera', async () => {
    const fn = vi.fn();
    await act(async () => root.render(<P fn={fn} />));
    await act(async () => { setVis('hidden'); });
    await flush(MS * 5);
    expect(fn).toHaveBeenCalledTimes(1);
    await act(async () => { setVis('visible'); });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('jendela browser blur: berhenti; fokus kembali: lanjut', async () => {
    const fn = vi.fn();
    await act(async () => root.render(<P fn={fn} />));
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    await act(async () => { window.dispatchEvent(new Event('blur')); });
    await flush(MS * 3);
    expect(fn).toHaveBeenCalledTimes(1);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('blur karena fokus pindah ke iframe di halaman ini (document.hasFocus() tetap true) tidak menghentikan polling', async () => {
    const fn = vi.fn();
    await act(async () => root.render(<P fn={fn} />));
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    await act(async () => { window.dispatchEvent(new Event('blur')); });
    await flush(MS);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('idle 5 menit tanpa aktivitas: berhenti; aktivitas berikutnya memuat segera bila basi', async () => {
    resetUserActivityForTests(IDLE_AFTER_MS);
    const fn = vi.fn();
    await act(async () => root.render(<P fn={fn} />));
    await flush(IDLE_AFTER_MS);
    const atIdle = fn.mock.calls.length;
    await flush(MS * 30);
    expect(fn).toHaveBeenCalledTimes(atIdle);
    await act(async () => { window.dispatchEvent(new Event('keydown')); });
    expect(fn).toHaveBeenCalledTimes(atIdle + 1);
  });

  it('aktivitas mengundur idle', async () => {
    resetUserActivityForTests(IDLE_AFTER_MS);
    const fn = vi.fn();
    await act(async () => root.render(<P fn={fn} />));
    for (let i = 0; i < 4; i++) {
      await flush(IDLE_AFTER_MS - 1000);
      await act(async () => { window.dispatchEvent(new Event('pointermove')); });
    }
    expect(fn.mock.calls.length).toBeGreaterThanOrEqual(19);   // ~4 x (5 menit - 1 dtk) / 1 menit + 1, tanpa jeda idle
  });

  it('deps berubah: memuat segera walau belum basi', async () => {
    const fn = vi.fn();
    await act(async () => root.render(<P fn={fn} dep={1} />));
    await act(async () => root.render(<P fn={fn} dep={2} />));
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('jendela desktop dikecilkan: berhenti dan tidak ada timer', async () => {
    const fn = vi.fn();
    await act(async () => root.render(<P fn={fn} visible={false} />));
    await flush(MS * 3);
    expect(fn).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
