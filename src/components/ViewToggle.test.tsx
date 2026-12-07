// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import ViewToggle from './ViewToggle';
import { TopbarSlotContext } from './TopbarPortal';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let slot: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div'); slot = document.createElement('span'); slot.className = 'dsk-tbslot';
  document.body.append(host, slot); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); slot.remove(); });

const noop = () => {};
const render = (node: React.ReactNode) => act(() => root.render(node));

describe('ViewToggle', () => {
  it('di luar jendela Desktop: inline, slot kosong, aria-pressed mengikuti mode', () => {
    render(<ViewToggle mode="card" onChange={noop} />);
    expect(host.querySelector('[role="group"][aria-label="Tampilan daftar"]')).not.toBeNull();
    expect(slot.children).toHaveLength(0);
    expect(host.querySelector('[aria-label="Tampilan kartu"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('[aria-label="Tampilan tabel"]')!.getAttribute('aria-pressed')).toBe('false');
  });

  it('di dalam jendela Desktop: tampil di slot titlebar dan TIDAK inline; klik memanggil onChange', () => {
    const onChange = vi.fn();
    render(<TopbarSlotContext.Provider value={slot}><ViewToggle mode="table" onChange={onChange} /></TopbarSlotContext.Provider>);
    expect(host.querySelector('[role="group"]')).toBeNull();
    expect(slot.querySelector('.dsk-vt')).not.toBeNull();
    act(() => slot.querySelector<HTMLElement>('[aria-label="Tampilan kartu"]')!.click());
    expect(onChange).toHaveBeenCalledWith('card');
  });

  it('slot jendela belum terpasang (null): tidak dirender inline dulu', () => {
    render(<TopbarSlotContext.Provider value={null}><ViewToggle mode="table" onChange={noop} /></TopbarSlotContext.Provider>);
    expect(host.querySelector('[role="group"]')).toBeNull();
    expect(slot.children).toHaveLength(0);
  });

  it('lebih dari satu dalam satu jendela: hanya yang pertama ke slot, sisanya inline; yang pertama dilepas -> yang kedua pindah ke slot', () => {
    function Two() {
      const [first, setFirst] = useState(true);
      return (
        <TopbarSlotContext.Provider value={slot}>
          {first && <div id="a"><ViewToggle mode="table" onChange={noop} /></div>}
          <div id="b"><ViewToggle mode="card" onChange={noop} /></div>
          <button id="drop" onClick={() => setFirst(false)} />
        </TopbarSlotContext.Provider>
      );
    }
    render(<Two />);
    expect(slot.querySelectorAll('.dsk-vt')).toHaveLength(1);
    expect(host.querySelector('#a [role="group"]')).toBeNull();
    expect(host.querySelector('#b [role="group"]')).not.toBeNull();
    expect(slot.querySelector('[aria-label="Tampilan tabel"]')!.getAttribute('aria-pressed')).toBe('true');
    act(() => host.querySelector<HTMLElement>('#drop')!.click());
    expect(slot.querySelectorAll('.dsk-vt')).toHaveLength(1);
    expect(host.querySelector('#b [role="group"]')).toBeNull();
    expect(slot.querySelector('[aria-label="Tampilan kartu"]')!.getAttribute('aria-pressed')).toBe('true');
  });
});
