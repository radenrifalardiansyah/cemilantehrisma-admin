// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useNavHistory, type NavHistory } from './use-nav-history';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

let nav: NavHistory; let focus: (t: string | null) => void; let open: Set<string>;
function Probe() {
  const [cur, setCur] = useState<string | null>('a');
  const h = useNavHistory(cur, t => open.has(t), t => setCur(t));
  useEffect(() => { focus = setCur; nav = h; }, [h]);
  return <span data-cur={cur ?? ''} />;
}
const cur = () => host.querySelector('span')!.dataset.cur;

describe('useNavHistory: entri yang sama dengan menu aktif', () => {
  it('mundur/maju tidak aktif bila satu-satunya entri lain adalah menu yang sedang aktif (a -> b -> a, b ditutup)', () => {
    open = new Set(['a', 'b']);
    act(() => root.render(<Probe />));
    act(() => focus('b')); act(() => focus('a'));
    open.delete('b'); act(() => root.render(<Probe />));
    // Tidak ada menu lain yang bisa dituju: tombol Mundur tidak boleh aktif (klik akan "tidak melakukan apa-apa").
    expect(cur()).toBe('a');
    expect(nav.canBack).toBe(false);
    expect(nav.canForward).toBe(false);
  });
});
