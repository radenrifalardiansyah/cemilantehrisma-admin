import { describe, expect, it } from 'vitest';
import { MAX_QUOTA, closesAtPassed, validateReopenTime, buildPayload, emptyForm, fromLocalInput, periodBadge, quotaChanges, toDateOnly, toLocalInput, usedPercent, validateForm, type FormItem, type PeriodForm } from './po-periods-ui';

const item = (o: Partial<FormItem> = {}): FormItem => ({ productId: 'a', name: 'Nastar', weight: '', catalogPrice: 1000, warehouseStock: 0, quota: '10', price: '', used: 0, ...o });
const form = (o: Partial<PeriodForm> = {}): PeriodForm => ({ ...emptyForm(), name: 'Lebaran', opensAt: '2027-03-01T08:00', closesAt: '2027-03-05T08:00', items: [item()], ...o });

describe('periodBadge', () => {
  it('draft/tutup/buka/buka lewat tanggal', () => {
    expect(periodBadge({ status: 'draft', effectiveOpen: false }).label).toBe('Draft');
    expect(periodBadge({ status: 'closed', effectiveOpen: false }).label).toBe('Tutup');
    expect(periodBadge({ status: 'open', effectiveOpen: true }).label).toBe('Buka');
    expect(periodBadge({ status: 'open', effectiveOpen: false }).label).toBe('Buka (sudah lewat tanggal)');
  });
});

describe('tanggal', () => {
  it('bolak-balik ISO <-> input lokal', () => {
    const iso = '2027-03-01T01:30:00.000Z';
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
    expect(toLocalInput('')).toBe('');
    expect(fromLocalInput('')).toBe('');
  });
  it('toDateOnly', () => {
    expect(toDateOnly('2027-03-08T00:00:00.000Z')).toBe('2027-03-08');
    expect(toDateOnly(null)).toBe('');
  });
});

describe('validateForm', () => {
  it('valid', () => expect(validateForm(form())).toBeNull());
  it('baris produk kosong (produk belum dipilih) ditolak dengan pesan jelas', () => {
    expect(validateForm(form({ items: [item(), item({ productId: '', name: '' })] }))).toMatch(/Pilih produk/);
  });
  it('tanpa baris produk tetap valid (draft)', () => expect(validateForm(form({ items: [] }))).toBeNull());
  it('nama kosong, tanggal terbalik, kuota bukan angka, kuota di bawah terpakai', () => {
    expect(validateForm(form({ name: ' ' }))).toMatch(/Nama/);
    expect(validateForm(form({ opensAt: '2027-03-06T00:00' }))).toMatch(/setelah waktu buka/);
    expect(validateForm(form({ items: [item({ quota: '' })] }))).toMatch(/wajib diisi/);
    expect(validateForm(form({ items: [item({ quota: '1.5' })] }))).toMatch(/bulat/);
    expect(validateForm(form({ items: [item({ quota: '3', used: 5 })] }))).toMatch(/di bawah 5/);
  });
});

describe('validateForm: batas kuota dan harga PO', () => {
  it('kuota 0 sah, di atas batas int32 ditolak', () => {
    expect(validateForm(form({ items: [item({ quota: '0' })] }))).toBeNull();
    expect(validateForm(form({ items: [item({ quota: String(MAX_QUOTA) })] }))).toBeNull();
    expect(validateForm(form({ items: [item({ quota: String(MAX_QUOTA + 1) })] }))).toMatch(/bulat/);
    expect(validateForm(form({ items: [item({ quota: '-1' })] }))).toMatch(/bulat/);
  });
  it('harga PO: kosong sah; 0, desimal, negatif, bukan angka ditolak', () => {
    expect(validateForm(form({ items: [item({ price: '' })] }))).toBeNull();
    expect(validateForm(form({ items: [item({ price: '15000' })] }))).toBeNull();
    for (const price of ['0', '1.5', '-5', 'abc', '1e3']) expect(validateForm(form({ items: [item({ price })] }))).toMatch(/Harga PO.*lebih dari 0/);
  });
});

describe('buka kembali', () => {
  const now = Date.parse('2027-03-10T00:00:00.000Z');
  it('closesAtPassed: now >= closes_at dianggap lewat', () => {
    expect(closesAtPassed('2027-03-10T00:00:00.000Z', now)).toBe(true);
    expect(closesAtPassed('2027-03-09T00:00:00.000Z', now)).toBe(true);
    expect(closesAtPassed('2027-03-11T00:00:00.000Z', now)).toBe(false);
  });
  it('validateReopenTime: wajib diisi, harus setelah sekarang dan setelah waktu buka', () => {
    expect(validateReopenTime('', '2027-03-01T00:00:00.000Z', now)).toMatch(/wajib/);
    expect(validateReopenTime('2027-03-09T00:00:00.000Z', '2027-03-01T00:00:00.000Z', now)).toMatch(/setelah sekarang/);
    expect(validateReopenTime('2027-03-12T00:00:00.000Z', '2027-03-13T00:00:00.000Z', now)).toMatch(/setelah waktu buka/);
    expect(validateReopenTime('2027-03-12T00:00:00.000Z', '2027-03-01T00:00:00.000Z', now)).toBeNull();
  });
});

describe('buildPayload', () => {
  it('harga kosong -> null, kuota angka, catatan kosong -> null', () => {
    const p = buildPayload(form({ items: [item({ quota: '7', price: '' }), item({ productId: 'b', price: '9500' })] }));
    expect(p.items).toEqual([{ productId: 'a', quota: 7, priceOverride: null }, { productId: 'b', quota: 10, priceOverride: 9500 }]);
    expect(p.pickupNote).toBeNull();
    expect(p.pickupDate).toBeNull();
  });
});

describe('quotaChanges', () => {
  it('ubah, hapus, tambah', () => {
    const before = [{ productId: 'a', productName: 'Nastar', quota: 10 }, { productId: 'b', productName: 'Kastengel', quota: 5 }];
    const r = quotaChanges(before, form({ items: [item({ quota: '20' }), item({ productId: 'c', name: 'Putri Salju', quota: '4' })] }));
    expect(r).toEqual(['Nastar: kuota 10 menjadi 20', 'Kastengel: dihapus dari periode (kuota 5)', 'Putri Salju: produk baru, kuota 4']);
    expect(quotaChanges(before.slice(0, 1), form())).toEqual([]);
  });
});

describe('usedPercent', () => {
  it('batas 0..100', () => {
    expect(usedPercent(5, 10)).toBe(50);
    expect(usedPercent(15, 10)).toBe(100);
    expect(usedPercent(1, 0)).toBe(0);
  });
});

import { periodPrimaryAction } from './po-periods-ui';
describe('periodPrimaryAction', () => {
  it('menurut status; tanpa izin ubah: tidak ada tombol utama', () => {
    expect(periodPrimaryAction('draft', true)).toEqual({ action: 'open', label: 'Buka' });
    expect(periodPrimaryAction('open', true)).toEqual({ action: 'close', label: 'Tutup' });
    expect(periodPrimaryAction('closed', true)).toEqual({ action: 'reopen', label: 'Buka kembali' });
    expect(periodPrimaryAction('open', false)).toBeNull();
  });
});
