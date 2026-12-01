// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LayoutDashboard } from 'lucide-react';
import Dock from './Dock';
import DesktopIcons from './DesktopIcons';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mk = (tab: string) => ({ tab, label: tab.toUpperCase(), Icon: LayoutDashboard, color: '#D4691E', windowed: true, badge: 0 });
const items = [mk('a'), mk('b'), mk('c'), mk('open-only')];
let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const dt = () => ({ data: {} as Record<string, string>, effectAllowed: '', dropEffect: '', setData(k: string, v: string) { this.data[k] = v; } });
const fire = (el: Element, type: string, x = 0, y = 0, data = dt()) => {
  const ev = new Event(type, { bubbles: true, cancelable: true }) as Event & { dataTransfer?: unknown; clientX?: number; clientY?: number };
  ev.dataTransfer = data; ev.clientX = x; ev.clientY = y;
  act(() => { el.dispatchEvent(ev); });
  return ev;
};
// jsdom tidak punya layout: beri kotak 100x40 di (0,0) supaya titik tengah = 50 (x) / 20 (y).
const box = (el: Element) => { (el as HTMLElement).getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 40, right: 100, bottom: 40, x: 0, y: 0, toJSON() {} }); };
const dk = (label: string) => host.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;

describe('Dock: seret untuk menggeser urutan', () => {
  const render = (onMove?: (t: string, g: string, a: boolean) => void) => act(() => root.render(
    <Dock items={items} openTabs={new Set()} launchpadOpen={false} onLaunchpad={() => {}} onItem={() => {}} pinned={new Set(['a', 'b', 'c'])} onMovePin={onMove} />));

  it('hanya item yang disematkan bisa diseret; jendela terbuka non-pin dan Launchpad tidak', () => {
    render(() => {});
    expect(dk('A').draggable).toBe(true);
    expect(dk('OPEN-ONLY').draggable).toBe(false);
    expect(dk('Launchpad').draggable).toBe(false);
  });
  it('lepas di separuh kiri sasaran = sebelum; separuh kanan = sesudah', () => {
    const onMove = vi.fn(); render(onMove);
    box(dk('C'));
    const d = dt();
    fire(dk('A'), 'dragstart', 0, 0, d);
    expect(d.data['text/plain']).toBe('a');
    fire(dk('C'), 'dragover', 80, 10, d);
    expect(dk('C').getAttribute('data-drop')).toBe('after');
    fire(dk('C'), 'dragover', 10, 10, d);
    expect(dk('C').getAttribute('data-drop')).toBe('before');
    fire(dk('C'), 'drop', 10, 10, d);
    expect(onMove).toHaveBeenCalledWith('a', 'c', false);
    expect(dk('C').getAttribute('data-drop')).toBeNull();
  });
  it('lepas di separuh kanan memanggil onMove(after = true); lepas di item sendiri atau item non-pin diabaikan', () => {
    const onMove = vi.fn(); render(onMove);
    box(dk('B')); box(dk('OPEN-ONLY'));
    fire(dk('A'), 'dragstart');
    fire(dk('B'), 'dragover', 90, 10); fire(dk('B'), 'drop', 90, 10);
    expect(onMove).toHaveBeenLastCalledWith('a', 'b', true);
    onMove.mockClear();
    fire(dk('A'), 'dragstart');
    fire(dk('A'), 'dragover', 10, 10); fire(dk('A'), 'drop', 10, 10);
    fire(dk('OPEN-ONLY'), 'dragover', 10, 10); fire(dk('OPEN-ONLY'), 'drop', 10, 10);
    expect(onMove).not.toHaveBeenCalled();
  });
  it('batal (dragend) menghapus penanda; item yang diseret diberi tanda', () => {
    render(() => {});
    box(dk('B'));
    fire(dk('A'), 'dragstart');
    expect(dk('A').getAttribute('data-dragging')).toBe('true');
    fire(dk('B'), 'dragover', 10, 10);
    fire(dk('A'), 'dragend');
    expect(dk('A').getAttribute('data-dragging')).toBeNull();
    expect(dk('B').getAttribute('data-drop')).toBeNull();
  });
  it('tanpa onMovePin tidak ada perilaku seret (Klasik/semula tetap)', () => {
    render(undefined);
    expect(dk('A').draggable).toBe(false);
    expect(dk('A').getAttribute('draggable')).toBeNull();
  });
});

describe('DesktopIcons: seret untuk menggeser urutan (arah vertikal)', () => {
  it('separuh atas = sebelum, separuh bawah = sesudah', () => {
    const onMove = vi.fn();
    act(() => root.render(<DesktopIcons items={items.slice(0, 3)} onOpen={() => {}} onMovePin={onMove} />));
    const ico = (l: string) => host.querySelector<HTMLElement>(`[aria-label="Buka ${l}"]`)!;
    box(ico('C'));
    fire(ico('A'), 'dragstart');
    fire(ico('C'), 'dragover', 50, 35); fire(ico('C'), 'drop', 50, 35);
    expect(onMove).toHaveBeenLastCalledWith('a', 'c', true);
    fire(ico('A'), 'dragstart');
    fire(ico('C'), 'dragover', 50, 5); fire(ico('C'), 'drop', 50, 5);
    expect(onMove).toHaveBeenLastCalledWith('a', 'c', false);
  });
  it('tanpa onMovePin tidak bisa diseret', () => {
    act(() => root.render(<DesktopIcons items={items.slice(0, 2)} onOpen={() => {}} />));
    expect(host.querySelector<HTMLElement>('.dsk-ico')!.getAttribute('draggable')).toBeNull();
  });
});
