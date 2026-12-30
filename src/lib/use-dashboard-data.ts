'use client';

import { useCallback, useRef, useState } from 'react';
import type { PosProduct, PosCategory_Entry, PosReseller, PosBank, PosCustomer } from '@/lib/pos-types';
import type { BusinessAnalyticsData } from '@/components/dashboard/BusinessAnalyticsSection';

// Data dasbor & data bersama Kasir. Tiap sumber diterapkan begitu responsnya tiba (tidak saling menunggu), jadi satu
// endpoint yang lambat atau gagal hanya menahan bagiannya sendiri.

export interface DashMaterial { id: string; name: string; unit: string; stockQty: number; minStock?: number }
export interface SumOrder {
  customerName: string; total: number; createdAt?: { seconds: number }; date?: string;
  items?: { name: string; qty: number; subtotal: number }[];
}
export type SumOmzet = Pick<BusinessAnalyticsData, 'channels' | 'dailyTrend'>;
export interface SumRange { from: string; to: string }

const authHeaders = (token: string) => ({ 'x-admin-auth': token });

export function useDashboardShared(creds: string) {
  const [posProducts, setPosProducts] = useState<PosProduct[]>([]);
  const [posCategories, setPosCategories] = useState<PosCategory_Entry[]>([]);
  const [resellerList, setResellerList] = useState<PosReseller[]>([]);
  const [bankOptions, setBankOptions] = useState<PosBank[]>([]);
  const [customerList, setCustomerList] = useState<PosCustomer[]>([]);
  // null = belum pernah berhasil dimuat (dibedakan dari 0 / daftar kosong).
  const [productsReady, setProductsReady] = useState(false);
  const [resellerCount, setResellerCount] = useState<number | null>(null);
  const [materials, setMaterials] = useState<DashMaterial[] | null>(null);
  const [productsLoading, setProductsLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  // Penjaga urutan: respons dari muatan lama (atau dari sesi sebelum logout) tidak diterapkan.
  const seq = useRef(0);

  const fetchDash = useCallback(async (authHeader?: string) => {
    const my = ++seq.current;
    const headers = authHeaders(authHeader ?? creds);
    setLoading(true);
    setProductsLoading(true);
    // Gagal: data terakhir dipertahankan, tidak diganti kosong.
    const part = async <T,>(url: string, apply: (data: T) => void) => {
      try {
        const res = await fetch(url, { headers });
        if (!res.ok) return;
        const data = await res.json() as T;
        if (my === seq.current) apply(data);
      } catch {}
    };
    await Promise.all([
      part<{ products: PosProduct[] }>('/api/products', d => { setPosProducts(d.products); setProductsReady(true); })
        .then(() => { if (my === seq.current) setProductsLoading(false); }),
      part<{ resellers: (PosReseller & { status?: string })[] }>('/api/resellers', d => {
        setResellerCount(d.resellers.length);
        setResellerList(d.resellers.filter(r => r.status === 'approved'));
      }),
      part<{ categories: { id: string; name: string; emoji: string }[] }>('/api/categories', d =>
        setPosCategories(d.categories.map(c => ({ id: c.id, label: c.name, emoji: c.emoji })))),
      part<{ banks: PosBank[] }>('/api/master-banks', d => setBankOptions(d.banks)),
      part<{ customers: PosCustomer[] }>('/api/customers', d => setCustomerList(d.customers)),
      part<{ materials: DashMaterial[] }>('/api/materials', d => setMaterials(d.materials)),
    ]);
    if (my === seq.current) setLoading(false);
  }, [creds]);

  // Logout: data akun lama tidak boleh terbawa ke akun berikutnya (yang mungkin tidak punya izinnya).
  const resetDash = useCallback(() => {
    seq.current++;
    setPosProducts([]); setPosCategories([]); setResellerList([]); setBankOptions([]); setCustomerList([]);
    setProductsReady(false); setResellerCount(null); setMaterials(null);
    setProductsLoading(true); setLoading(true);
  }, []);

  return {
    posProducts, setPosProducts, posCategories, setPosCategories, resellerList, bankOptions, customerList,
    productCount: productsReady ? posProducts.length : null, resellerCount, materials,
    productsLoading, loading, fetchDash, resetDash,
  };
}

/** Ringkasan per periode: pesanan dan omzet dimuat sejajar, masing-masing tampil begitu tiba. `null` = belum ada untuk periode ini. */
export function useDashboardSummary(creds: string) {
  const [sumOrders, setSumOrders] = useState<SumOrder[] | null>(null);
  const [sumOmzet, setSumOmzet] = useState<SumOmzet | null>(null);
  const [sumRange, setSumRange] = useState<SumRange | null>(null);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [omzetLoading, setOmzetLoading] = useState(false);
  const [sumError, setSumError] = useState('');
  const seq = useRef(0);
  const shownKey = useRef('');

  const loadSummary = useCallback(async (range: SumRange, authHeader?: string) => {
    const token = authHeader ?? creds;
    if (!token) return;
    const my = ++seq.current;
    const key = `${range.from}|${range.to}`;
    // Ganti periode: kosongkan dulu, supaya pesanan periode baru tidak tampil berdampingan dengan omzet periode lama.
    // Muat ulang periode yang sama: data lama tetap tampil sampai penggantinya tiba.
    if (shownKey.current !== key) { shownKey.current = key; setSumOrders(null); setSumOmzet(null); }
    setSumRange(range);
    setSumError('');
    setOrdersLoading(true); setOmzetLoading(true);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    const part = async <T,>(url: string, apply: (data: T) => void, done: () => void) => {
      try {
        const res = await fetch(url, { headers: authHeaders(token), signal: ctrl.signal });
        if (!res.ok) throw new Error(`${url} ${res.status}`);
        const data = await res.json() as T;
        if (my === seq.current) apply(data);
      } catch (e) {
        if (my === seq.current) setSumError(e instanceof DOMException && e.name === 'AbortError' ? 'Server tidak merespons dalam 25 detik.' : 'Gagal memuat ringkasan.');
      }
      if (my === seq.current) done();
    };
    const qs = `from=${range.from}&to=${range.to}`;
    await Promise.all([
      part<{ orders: SumOrder[] }>(`/api/orders?${qs}`, d => setSumOrders(d.orders), () => setOrdersLoading(false)),
      // Omzet semua channel (kasir, online, konsinyasi, pendapatan lain): aturan hitung sama dengan Laporan Keuangan
      // (belum lunas / dibatalkan tidak dihitung).
      part<SumOmzet>(`/api/analytics/overview?${qs}`, d => setSumOmzet(d), () => setOmzetLoading(false)),
    ]);
    clearTimeout(timer);
  }, [creds]);

  const resetSummary = useCallback(() => {
    seq.current++;
    shownKey.current = '';
    setSumOrders(null); setSumOmzet(null); setSumRange(null); setSumError('');
    setOrdersLoading(false); setOmzetLoading(false);
  }, []);

  return { sumOrders, sumOmzet, sumRange, ordersLoading, omzetLoading, sumLoading: ordersLoading || omzetLoading, sumError, loadSummary, resetSummary };
}
