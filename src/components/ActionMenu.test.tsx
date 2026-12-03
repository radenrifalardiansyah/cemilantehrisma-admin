// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import ActionMenu, { type MenuItem } from './ActionMenu';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });
const render = (n: ReactNode) => act(() => root.render(n));
const trigger = () => host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
const menu = () => document.querySelector<HTMLElement>('[role="menu"]');
const items = () => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'));
const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const key = (el: Element, k: string) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); });

const make = (onSelect = vi.fn(), onDel = vi.fn()): MenuItem[] => [
  { id: 'a', label: 'Cetak', onSelect },
  { id: 'b', label: 'Retur', disabled: true, onSelect },
  { id: 's', separator: true },
  { id: 'c', label: 'Hapus', danger: true, onSelect: onDel },
];

describe('ActionMenu', () => {
  it('pemicu beratribut ARIA; klik membuka menu di portal body dan menutupnya lagi', () => {
    render(<ActionMenu items={make()} />);
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(menu()).toBeNull();
    click(trigger());
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(menu()).not.toBeNull();
    expect(host.contains(menu())).toBe(false);
    expect(items().map(i => i.textContent)).toEqual(['Cetak', 'Retur', 'Hapus']);
  });
  it('item nonaktif tidak memanggil aksi dan menu tetap terbuka', () => {
    const onSelect = vi.fn();
    render(<ActionMenu items={make(onSelect)} />);
    click(trigger());
    const retur = items()[1];
    expect(retur.hasAttribute('disabled')).toBe(true);
    click(retur);
    expect(onSelect).not.toHaveBeenCalled();
  });
  it('klik item memanggil aksi dan menutup menu; item berbahaya bertanda danger', () => {
    const onSelect = vi.fn(); const onDel = vi.fn();
    render(<ActionMenu items={make(onSelect, onDel)} />);
    click(trigger());
    expect(items()[2].getAttribute('data-danger')).toBe('true');
    click(items()[2]);
    expect(onDel).toHaveBeenCalledTimes(1);
    expect(menu()).toBeNull();
  });
  it('Esc menutup dan fokus kembali ke pemicu; panah bawah melompati item nonaktif', () => {
    render(<ActionMenu items={make()} />);
    click(trigger());
    expect(document.activeElement).toBe(items()[0]);
    key(menu()!, 'ArrowDown');
    expect(document.activeElement).toBe(items()[2]);
    key(menu()!, 'Escape');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });
  it('panah bawah pada pemicu membuka menu; klik di luar menutup', () => {
    render(<ActionMenu items={make()} />);
    key(trigger(), 'ArrowDown');
    expect(menu()).not.toBeNull();
    act(() => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    expect(menu()).toBeNull();
  });
  it('Enter pada item terfokus memanggil aksi', () => {
    const onSelect = vi.fn();
    render(<ActionMenu items={make(onSelect)} />);
    click(trigger());
    key(menu()!, 'Enter');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
  it('pemicu nonaktif tidak membuka menu', () => {
    render(<ActionMenu items={make()} disabled />);
    click(trigger());
    expect(menu()).toBeNull();
  });
});
