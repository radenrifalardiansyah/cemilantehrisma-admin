// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NAV_HISTORY_MAX, useNavHistory, type NavHistory } from './use-nav-history';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

// Pemanggil meniru DesktopShell: go() memfokuskan tab (mengubah `current`).
let nav: NavHistory; let focus: (t: string | null) => void; let open: Set<string>;
function Probe({ initial }: { initial: string | null }) {
  const [cur, setCur] = useState<string | null>(initial);
  const h = useNavHistory(cur, t => open.has(t), t => setCur(t));
  useEffect(() => { focus = setCur; nav = h; }, [h]);
  return <span data-cur={cur ?? ''} />;
}
const cur = () => host.querySelector('span')!.dataset.cur;
const mount = (initial: string | null, tabs: string[]) => { open = new Set(tabs); act(() => root.render(<Probe initial={initial} />)); };

describe('useNavHistory', () => {
  it('awal: mundur/maju nonaktif', () => {
    mount('a', ['a', 'b']);
    expect(nav.canBack).toBe(false); expect(nav.canForward).toBe(false);
  });

  it('fokus berpindah a -> b -> c: mundur ke b lalu a, maju kembali; fokus baru membuang riwayat maju', () => {
    mount('a', ['a', 'b', 'c', 'd']);
    act(() => focus('b')); act(() => focus('c'));
    expect(nav.canBack).toBe(true); expect(nav.canForward).toBe(false);
    act(() => nav.back()); expect(cur()).toBe('b');
    expect(nav.canForward).toBe(true);
    act(() => nav.back()); expect(cur()).toBe('a');
    expect(nav.canBack).toBe(false);
    act(() => nav.forward()); expect(cur()).toBe('b');
    act(() => focus('d'));                       // cabang baru: c terbuang
    expect(nav.canForward).toBe(false);
    act(() => nav.back()); expect(cur()).toBe('b');
  });

  it('entri yang jendelanya sudah ditutup dilewati; bila semuanya tertutup mundur nonaktif', () => {
    mount('a', ['a', 'b', 'c']);
    act(() => focus('b')); act(() => focus('c'));
    open.delete('b'); act(() => root.render(<Probe initial="a" />));
    act(() => nav.back()); expect(cur()).toBe('a');
    open.delete('a'); act(() => focus('c'));
    expect(nav.canBack).toBe(false);
  });

  it('fokus kosong (semua dikecilkan) tidak menambah entri; berbatas NAV_HISTORY_MAX', () => {
    mount('a', ['a', 'b']);
    act(() => focus(null));
    expect(nav.canBack).toBe(false);
    const many = Array.from({ length: NAV_HISTORY_MAX + 10 }, (_, i) => `t${i}`);
    mount('t0', many);
    for (const t of many.slice(1)) act(() => focus(t));
    let steps = 0;
    while (nav.canBack && steps < 100) { act(() => nav.back()); steps++; }
    expect(steps).toBe(NAV_HISTORY_MAX - 1);
  });
});
