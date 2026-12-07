// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { clearAllViewModes, useViewMode, type ViewMode } from './useViewMode';
import { ListViewContext } from './ListViewContext';
import type { ListViewId } from './appearance';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { localStorage.clear(); Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true }); host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

function Probe({ k = 'x', def }: { k?: string; def?: ViewMode }) {
  const [m, set] = useViewMode(k, def);
  return <><span id="m">{m}</span><button id="t" onClick={() => set('table')} /></>;
}
const mount = (global?: ListViewId, def?: ViewMode) => act(() => root.render(global ? <ListViewContext.Provider value={global}><Probe def={def} /></ListViewContext.Provider> : <Probe def={def} />));
const mode = () => host.querySelector('#m')!.textContent;

describe('useViewMode: prioritas', () => {
  it('tanpa provider = perilaku lama: defaultMode (table bila tak diberi), lalu pilihan tersimpan', () => {
    mount(); expect(mode()).toBe('table');
    act(() => root.unmount()); root = createRoot(host);
    mount(undefined, 'card'); expect(mode()).toBe('card');
    act(() => root.unmount()); root = createRoot(host);
    localStorage.setItem('viewMode:x', 'table');
    mount(undefined, 'card'); expect(mode()).toBe('table');
  });

  it('global (bukan auto) mengalahkan defaultMode tab; auto tidak mengubah apa pun', () => {
    mount('card', 'table'); expect(mode()).toBe('card');
    act(() => root.unmount()); root = createRoot(host);
    mount('table', 'card'); expect(mode()).toBe('table');
    act(() => root.unmount()); root = createRoot(host);
    mount('auto', 'card'); expect(mode()).toBe('card');
  });

  it('pilihan eksplisit per key mengalahkan global', () => {
    localStorage.setItem('viewMode:x', 'table');
    mount('card', 'card'); expect(mode()).toBe('table');
  });

  it('layar < 640px: kartu walau global/eksplisit tabel; pilihan pengguna di sesi itu tetap berfungsi', () => {
    Object.defineProperty(window, 'innerWidth', { value: 400, configurable: true });
    localStorage.setItem('viewMode:x', 'table');
    mount('table', 'table'); expect(mode()).toBe('card');
    act(() => host.querySelector<HTMLElement>('#t')!.click()); expect(mode()).toBe('table');
    expect(localStorage.getItem('viewMode:x')).toBe('table');
  });

  it('setMode menyimpan ke localStorage dan langsung berlaku', () => {
    mount('card', 'table'); act(() => host.querySelector<HTMLElement>('#t')!.click());
    expect(mode()).toBe('table'); expect(localStorage.getItem('viewMode:x')).toBe('table');
  });

  it('clearAllViewModes menghapus hanya viewMode:* dan komponen yang sedang tampil kembali ke global', () => {
    localStorage.setItem('viewMode:x', 'table'); localStorage.setItem('viewMode:y', 'card'); localStorage.setItem('ui-appearance:last', '{}'); localStorage.setItem('lain', '1');
    mount('card', 'table'); expect(mode()).toBe('table');
    let n = 0; act(() => { n = clearAllViewModes(); });
    expect(n).toBe(2);
    expect(mode()).toBe('card');
    expect(Object.keys(localStorage).sort()).toEqual(['lain', 'ui-appearance:last']);
  });
});
