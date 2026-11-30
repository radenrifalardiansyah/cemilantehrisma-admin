import { describe, expect, it } from 'vitest';
import { WIDGET_SPECS } from '@/lib/widgets';
import { WIDGET_REGISTRY, getWidgetDefinition, widgetAllowed } from './registry';

const NEW = ['sales-today', 'orders-pending', 'low-stock', 'wallet-balance'] as const;

describe('registry: widget berdata (W2)', () => {
  it('keempat tipe terdaftar dengan label Indonesia, ikon, komponen, dan spec yang sinkron', () => {
    const labels: Record<string, string> = { 'sales-today': 'Penjualan hari ini', 'orders-pending': 'Pesanan perlu diproses', 'low-stock': 'Stok menipis', 'wallet-balance': 'Saldo dompet' };
    for (const t of NEW) {
      const d = getWidgetDefinition(t)!;
      expect(d.label).toBe(labels[t]);
      expect(d.icon).toBeTruthy();
      expect(typeof d.Component).toBe('function');
      expect(d.allowedSizes).toEqual(WIDGET_SPECS[t].allowedSizes);
      expect(d.permission).toEqual(WIDGET_SPECS[t].permission);
      expect(Object.keys(WIDGET_REGISTRY)).toContain(t);
    }
  });
  it('widgetAllowed mengikuti izin view fitur terkait (menu "Tambah widget" menyembunyikan yang tak berizin)', () => {
    const only = (f: string) => (feature: string, action: string) => feature === f && action === 'view';
    expect(widgetAllowed(getWidgetDefinition('sales-today')!, only('dashboard'))).toBe(true);
    expect(widgetAllowed(getWidgetDefinition('sales-today')!, only('orders'))).toBe(false);
    expect(widgetAllowed(getWidgetDefinition('orders-pending')!, only('orders'))).toBe(true);
    expect(widgetAllowed(getWidgetDefinition('low-stock')!, only('products'))).toBe(true);
    expect(widgetAllowed(getWidgetDefinition('wallet-balance')!, only('wallets'))).toBe(true);
    expect(widgetAllowed(getWidgetDefinition('wallet-balance')!, () => false)).toBe(false);
  });
});
