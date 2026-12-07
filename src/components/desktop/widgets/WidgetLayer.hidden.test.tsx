// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import WidgetLayer from './WidgetLayer';
import type { DesktopWidgetsApi } from './registry';
import { makeArea } from '../window-reducer';
import type { WidgetInstance } from '@/lib/widgets';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const clock: WidgetInstance = { id: 'clk00001', type: 'clock', col: 0, row: 0, size: 's', config: {} };
const bigNote: WidgetInstance = { id: 'not00001', type: 'note', col: 0, row: 2, size: 'l', config: { text: '' } };   // 4x3 sel

let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

const api = (widgets: WidgetInstance[], can: DesktopWidgetsApi['can'] = () => true): DesktopWidgetsApi => ({ widgets, apply: () => true, setConfig: () => {}, creds: 't', can });
const indicator = () => document.querySelector('.dsk-wg-hidden');

describe('WidgetLayer: penanda widget disembunyikan', () => {
  it('layar besar: semua muat, tidak ada penanda', () => {
    act(() => root.render(<WidgetLayer api={api([clock, bigNote])} area={makeArea(1600, 900, 'windows')} onContext={() => {}} />));
    expect(document.querySelectorAll('.dsk-wg')).toHaveLength(2);
    expect(indicator()).toBeNull();
  });
  it('layar kecil: widget yang tidak muat disembunyikan dan jumlahnya ditampilkan', () => {
    act(() => root.render(<WidgetLayer api={api([clock, bigNote])} area={makeArea(1024, 420, 'windows')} onContext={() => {}} />));
    const shown = document.querySelectorAll('.dsk-wg').length;
    expect(shown).toBeLessThan(2);
    expect(indicator()?.textContent).toBe(`${2 - shown} widget disembunyikan`);
    expect(indicator()?.getAttribute('role')).toBe('status');
  });
  it('kembali muat setelah layar membesar: penanda hilang (data tidak pernah diubah)', () => {
    const a = api([clock, bigNote]);
    act(() => root.render(<WidgetLayer api={a} area={makeArea(1024, 420, 'windows')} onContext={() => {}} />));
    expect(indicator()).not.toBeNull();
    act(() => root.render(<WidgetLayer api={a} area={makeArea(1600, 900, 'windows')} onContext={() => {}} />));
    expect(indicator()).toBeNull();
    expect(document.querySelectorAll('.dsk-wg')).toHaveLength(2);
  });
  it('widget tanpa izin tidak dihitung sebagai "disembunyikan" (hanya yang diizinkan tapi tidak muat)', () => {
    const sales: WidgetInstance = { id: 'sal00001', type: 'sales-today', col: 0, row: 0, size: 'm', config: {} };
    const small = makeArea(1024, 300, 'windows');   // terlalu pendek untuk widget 2 baris
    act(() => root.render(<WidgetLayer api={api([sales], () => true)} area={small} onContext={() => {}} />));
    expect(document.querySelectorAll('.dsk-wg')).toHaveLength(0);
    expect(indicator()?.textContent).toBe('1 widget disembunyikan');         // diizinkan tapi tidak muat -> dihitung
    act(() => root.render(<WidgetLayer api={api([sales], () => false)} area={small} onContext={() => {}} />));
    expect(document.querySelectorAll('.dsk-wg')).toHaveLength(0);
    expect(indicator()).toBeNull();                                            // tanpa izin -> tidak dihitung
  });
});
