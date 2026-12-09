// @vitest-environment jsdom
// Review Aisha: ModulesTab (320542e). Temuan lama pada move() (tidak ada rollback bila server menolak; kolom Urut memakai m.order yang tidak diperbarui) kini terlihat juga di daftar Finder.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import ModulesTab from '@/components/tabs/ModulesTab';
import { setupKit, click, type Kit } from '@/components/tabs/sectionTestKit';

vi.mock('@/components/TopbarPortal', async orig => ({ ...(await orig<typeof import('@/components/TopbarPortal')>()), default: () => null }));

const mo = (id: string, name: string, order: number) => ({ id, name, order, isActive: true, icon: 'Blocks' });
const MODULES = [mo('penjualan', 'Penjualan', 0), mo('gudang', 'Gudang', 1), mo('mitra', 'Mitra', 2)];
let kit: Kit;
afterEach(() => kit.cleanup());
const tab = () => <ModulesTab creds="x" can={(() => true) as never} onChanged={() => {}} />;
const names = () => [...document.querySelectorAll('.fl-row')].map(r => r.querySelector('.font-semibold')?.textContent);
const urut = () => [...document.querySelectorAll('.fl-row')].map(r => r.querySelectorAll('.fl-cell')[1]?.textContent);
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 30)); });
const upOf = (name: string) => document.querySelector(`[aria-label="Naikkan modul ${name}"]`)!;

describe('Modul: Naikkan/Turunkan', () => {
  it('kolom Urut mengikuti urutan baru setelah Naikkan berhasil', async () => {
    kit = setupKit({ '/api/modules': { modules: MODULES }, '/api/modules/reorder': {} });
    await kit.show(tab(), { label: 'Modul' });
    await click(upOf('Gudang')); await settle();
    expect(names()).toEqual(['Gudang', 'Penjualan', 'Mitra']);
    expect(urut()).toEqual(['1', '2', '3']);
  });
  it('bila server menolak urutan baru (500), tampilan kembali ke urutan semula', async () => {
    kit = setupKit({ '/api/modules': { modules: MODULES }, '/api/modules/reorder': { __status: 500 } });
    await kit.show(tab(), { label: 'Modul' });
    await click(upOf('Gudang')); await settle();
    expect(names()).toEqual(['Penjualan', 'Gudang', 'Mitra']);
  });
});
