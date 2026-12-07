// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Store } from 'lucide-react';
import { WindowSectionsContext, useWindowSections, type RegisteredSections, type WindowSectionsConfig } from './WindowSectionsContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const cfg = (over: Partial<WindowSectionsConfig> = {}): WindowSectionsConfig => ({
  label: 'Filter', groups: [{ id: 'g', items: [{ id: 'a', label: 'A', Icon: Store, count: 1 }] }], activeId: 'a', onSelect: () => {}, ...over,
});
function Tab({ c }: { c: WindowSectionsConfig }) { const s = useWindowSections(c); return <i data-active={String(s.active)} data-in={String(s.inSidebar)} />; }
const last = () => { const i = document.querySelector('i')!; return { active: i.dataset.active === 'true', inSidebar: i.dataset.in === 'true' }; };
const mount = (c: WindowSectionsConfig | null, set: (s: RegisteredSections | null) => void, sidebarVisible = true) =>
  act(() => root.render(<WindowSectionsContext.Provider value={{ set, sidebarVisible }}>{c && <Tab c={c} />}</WindowSectionsContext.Provider>));

describe('useWindowSections', () => {
  it('tanpa penyedia: no-op, active=false, inSidebar=false', () => {
    act(() => root.render(<Tab c={cfg()} />));
    expect(last()).toEqual({ active: false, inSidebar: false });
  });

  it('mendaftar saat mount dan mencabut (null) saat unmount', () => {
    const set = vi.fn();
    mount(cfg(), set);
    expect(set).toHaveBeenCalledTimes(1);
    expect(set.mock.calls[0][0].label).toBe('Filter');
    mount(null, set);
    expect(set).toHaveBeenLastCalledWith(null);
  });

  it('render ulang dengan isi sama (objek/handler baru) tidak mendaftar ulang; isi berubah mendaftar ulang', () => {
    const set = vi.fn();
    mount(cfg(), set);
    mount(cfg({ onSelect: () => {} }), set);
    mount(cfg(), set);
    expect(set).toHaveBeenCalledTimes(1);
    mount(cfg({ activeId: 'b' }), set);
    expect(set).toHaveBeenCalledTimes(2);
    mount(cfg({ activeId: 'b', groups: [{ id: 'g', items: [{ id: 'a', label: 'A', Icon: Store, count: 2 }] }] }), set);
    expect(set).toHaveBeenCalledTimes(3);
  });

  it('onSelect terdaftar stabil dan selalu memanggil handler terbaru', () => {
    const set = vi.fn(); const h1 = vi.fn(); const h2 = vi.fn();
    mount(cfg({ onSelect: h1 }), set);
    const registered = set.mock.calls[0][0] as RegisteredSections;
    mount(cfg({ onSelect: h2 }), set);
    registered.onSelect('a');
    expect(h1).not.toHaveBeenCalled();
    expect(h2).toHaveBeenCalledWith('a');
  });

  it('inSidebar mengikuti sidebar jendela: false saat tersembunyi (tab harus menampilkan kontrolnya sendiri)', () => {
    const set = vi.fn();
    mount(cfg(), set, true);
    expect(last()).toEqual({ active: true, inSidebar: true });
    mount(cfg(), set, false);
    expect(last()).toEqual({ active: true, inSidebar: false });
  });
});
