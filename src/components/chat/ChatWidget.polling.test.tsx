// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import ChatWidget from './ChatWidget';
import { IDLE_AFTER_MS, resetUserActivityForTests } from '@/lib/user-activity';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Chat yang tidak dipakai tidak boleh menambah pemanggilan fungsi Vercel: badge belum dibaca ikut di heartbeat (tanpa polling /api/chat/unread),
// heartbeat 90 dtk hanya saat admin dipakai (terlihat, fokus, tidak idle).
let host: HTMLDivElement; let root: Root; let calls: string[]; let unread: string[] | null;
beforeEach(() => {
  vi.useFakeTimers();
  calls = []; unread = ['team'];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url);
    if (url === '/api/chat/heartbeat') return { ok: true, status: 200, json: async () => ({ ok: true, pendingLoginRequest: null, unreadRoomIds: unread }) };
    if (url === '/api/chat/accounts') return { ok: true, status: 200, json: async () => ({ accounts: [] }) };
    return { ok: true, status: 200, json: async () => ({}) };
  }));
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const mount = async () => {
  await act(async () => { root.render(<ChatWidget username="rifal" creds="x" avatar={null} canKick={false} onForceLogout={() => {}} onPendingLoginRequest={() => {}} />); });
  await flush();
};
const polls = () => calls.filter(u => u !== '/api/chat/accounts');

describe('ChatWidget: polling hemat', () => {
  it('hanya heartbeat (tanpa /api/chat/unread), tiap 90 dtk; badge belum dibaca dari respons heartbeat', async () => {
    await mount();
    expect(polls()).toEqual(['/api/chat/heartbeat']);
    expect(document.body.textContent).toContain('1');
    await flush(10 * 60_000);
    expect(polls().every(u => u === '/api/chat/heartbeat')).toBe(true);
    expect(polls()).toHaveLength(1 + Math.floor(10 * 60_000 / 90_000));
  });

  it('unreadRoomIds null (gagal dihitung di server): badge lama dipertahankan', async () => {
    await mount();
    unread = null;
    await flush(90_000);
    expect(document.body.textContent).toContain('1');
  });

  it('admin tidak dipakai (idle 5 menit): tidak ada request chat sama sekali sampai ada aktivitas', async () => {
    resetUserActivityForTests(IDLE_AFTER_MS);
    await mount();
    await flush(IDLE_AFTER_MS);
    const atIdle = polls().length;
    await flush(60 * 60_000);
    expect(polls()).toHaveLength(atIdle);
    await act(async () => { window.dispatchEvent(new Event('pointerdown')); });
    await flush();
    expect(polls()).toHaveLength(atIdle + 1);
  });
});
