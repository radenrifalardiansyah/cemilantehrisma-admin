import { describe, expect, it } from 'vitest';
import { WIDGET_SPECS, parseStrictWidgets, parseWidgets, type WidgetConfig, type WidgetInstance } from './widgets';

const TYPES = ['sales-today', 'orders-pending', 'low-stock', 'wallet-balance'] as const;
const w = (type: string, size: string, extra: Partial<WidgetInstance> & { config?: unknown } = {}) => ({ id: 'abcd1234', type, col: 0, row: 0, size, ...extra });

describe('spec widget berdata (W2)', () => {
  it('ukuran dan izin sesuai rancangan', () => {
    expect(WIDGET_SPECS['sales-today']).toMatchObject({ defaultSize: 's', allowedSizes: ['s', 'm'], permission: { feature: 'dashboard', action: 'view' } });
    expect(WIDGET_SPECS['orders-pending']).toMatchObject({ defaultSize: 's', allowedSizes: ['s', 'm'], permission: { feature: 'orders', action: 'view' } });
    expect(WIDGET_SPECS['low-stock']).toMatchObject({ defaultSize: 'm', allowedSizes: ['m', 'l'], permission: { feature: 'products', action: 'view' } });
    expect(WIDGET_SPECS['wallet-balance']).toMatchObject({ defaultSize: 'm', allowedSizes: ['m', 'l'], permission: { feature: 'wallets', action: 'view' } });
  });

  it.each(TYPES)('%s: PUT menerima config kosong / tanpa config pada tiap ukuran yang diizinkan', type => {
    for (const size of WIDGET_SPECS[type].allowedSizes) {
      expect(parseStrictWidgets([w(type, size, { config: {} })]), `${type}/${size}`).toEqual([{ id: 'abcd1234', type, col: 0, row: 0, size, config: {} }]);
      expect(parseStrictWidgets([w(type, size)])?.[0].config).toBeUndefined();
    }
  });

  it.each(TYPES)('%s: menolak ukuran yang tidak diizinkan, config berisi kunci apa pun, dan config bukan objek', type => {
    const bad = (['s', 'm', 'l'] as const).find(s => !WIDGET_SPECS[type].allowedSizes.includes(s))!;
    expect(parseStrictWidgets([w(type, bad)])).toBeNull();
    expect(parseStrictWidgets([w(type, WIDGET_SPECS[type].defaultSize, { config: { text: 'x' } })])).toBeNull();
    expect(parseStrictWidgets([w(type, WIDGET_SPECS[type].defaultSize, { config: [] as unknown as WidgetConfig })])).toBeNull();
    expect(parseStrictWidgets([w(type, WIDGET_SPECS[type].defaultSize, { config: 'x' as unknown as WidgetConfig })])).toBeNull();
    expect(parseStrictWidgets([w(type, 'xl')])).toBeNull();
  });

  it.each(TYPES)('%s: pembacaan toleran membuang config asing dan memperbaiki ukuran buruk ke bawaan', type => {
    const [got] = parseWidgets([w(type, 'zz', { config: { text: 'x', zzz: 1 } })])!;
    expect(got.config).toEqual({});
    expect(got.size).toBe(WIDGET_SPECS[type].defaultSize);
  });

  it('keempat tipe bisa hidup berdampingan dengan jam dan catatan (id unik)', () => {
    const list = [
      w('sales-today', 's'), { ...w('orders-pending', 's'), id: 'b2345678', col: 2 }, { ...w('low-stock', 'm'), id: 'c3456789', row: 2 }, { ...w('wallet-balance', 'l'), id: 'd4567890', row: 4 },
      { ...w('clock', 's'), id: 'e5678901', col: 4 },
    ];
    expect(parseStrictWidgets(list)).toHaveLength(5);
  });
});
