// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ExtraCostsEditor from './ExtraCostsEditor';
import { rowsToCosts, type CostRow } from '@/lib/purchase-extra-costs';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let box: HTMLDivElement; let root: Root; let last: CostRow[] = [];
beforeEach(() => { last = []; box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box); });
afterEach(() => { act(() => root.unmount()); box.remove(); });

function Host({ fallback }: { fallback: string | null }) {
  const [rows, setRows] = useState<CostRow[]>([]);
  return <ExtraCostsEditor rows={rows} onChange={r => { last = r; setRows(r); }} walletOptions={[{ value: 'kas', label: 'Kas' }]} walletNames={{ kas: 'Kas' }} fallbackWallet={fallback} hint="petunjuk" />;
}
const mount = (fallback: string | null) => act(() => root.render(<Host key={String(fallback)} fallback={fallback} />));
const click = (find: (b: HTMLButtonElement) => boolean) => act(() => { [...box.querySelectorAll('button')].find(find)!.click(); });
const type = (id: string, value: string) => act(() => {
  const el = box.querySelector<HTMLInputElement>(`#${id}`)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const addRow = () => click(b => !!b.textContent?.includes('Tambah Biaya'));

describe('ExtraCostsEditor', () => {
  it('tambah, isi, ganti jenis (Lain-lain wajib keterangan), hapus', () => {
    mount('kas');
    addRow();
    type('extra-cost-amount-0', '2500');
    expect(rowsToCosts(last)).toEqual([{ type: 'admin', label: '', amount: 2500, walletId: '' }]);
    click(b => b.textContent === 'Biaya Lain-lain');
    expect(box.textContent).toContain('Isi keterangan untuk Biaya Lain-lain.');
    type('extra-cost-label-0', 'Ongkir');
    expect(box.textContent).not.toContain('Isi keterangan untuk Biaya Lain-lain.');
    click(b => b.getAttribute('aria-label') === 'Hapus biaya baris 1');
    expect(last).toEqual([]);
  });
  it('dompet wajib di tahap pembayaran tanpa dompet utama, tidak wajib di tahap rencana', () => {
    mount('');
    addRow(); type('extra-cost-amount-0', '2500');
    expect(box.textContent).toContain('Pilih dompet pembayarannya dulu.');
    mount(null);
    addRow(); type('extra-cost-amount-0', '2500');
    expect(box.textContent).not.toContain('Pilih dompet pembayarannya dulu.');
  });
});
