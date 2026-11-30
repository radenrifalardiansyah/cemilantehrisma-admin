import { describe, expect, it } from 'vitest';
import { MAX_AGENDA_NOTES, MAX_AGENDA_TEXT, MAX_CONFIG_JSON, WIDGET_SPECS, parseStrictWidgets, parseWidgets, type AgendaNote, type WidgetInstance } from './widgets';

const n = (i: number, over: Partial<AgendaNote> = {}): AgendaNote => ({ id: `ag${String(i).padStart(6, '0')}`, date: '2026-11-26', text: `Bayar supplier ${i}`, ...over });
const cal = (notes: unknown): WidgetInstance => ({ id: 'cal00001', type: 'calendar', col: 0, row: 0, size: 't', config: { notes } as never });
const spec = WIDGET_SPECS.calendar;

describe("spec 'welcome'", () => {
  it('config kosong, hanya ukuran Tinggi t (default t), tanpa izin; kunci apa pun ditolak; clock tetap valid', () => {
    const w = WIDGET_SPECS.welcome;
    expect(w.defaultSize).toBe('t'); expect(w.allowedSizes).toEqual(['t']); expect(w.permission).toBeUndefined();
    expect(w.strictConfig(undefined)).toEqual({}); expect(w.strictConfig({})).toEqual({}); expect(w.strictConfig({ x: 1 })).toBeNull();
    expect(w.cleanConfig({ x: 1 })).toEqual({});
    expect(WIDGET_SPECS.clock).toBeTruthy();
    expect(parseStrictWidgets([{ id: 'w1', type: 'welcome', col: 0, row: 0, size: 't', config: {} }])).toHaveLength(1);
    expect(parseStrictWidgets([{ id: 'w1', type: 'welcome', col: 0, row: 0, size: 'm', config: {} }])).toBeNull();   // ukuran lama ditolak di PUT
    // data tersimpan berukuran lama (m/l) dinormalkan ke 't' saat dibaca, bukan dibuang
    expect(parseWidgets([{ id: 'w1', type: 'welcome', col: 0, row: 0, size: 'l', config: {} }])![0].size).toBe('t');
    expect(parseWidgets([{ id: 'c1', type: 'calendar', col: 0, row: 0, size: 'm', config: { notes: [] } }])![0].size).toBe('t');
    expect(parseStrictWidgets([{ id: 'w1', type: 'welcome', col: 0, row: 0, size: 's' }])).toBeNull();
    expect(parseStrictWidgets([{ id: 'w1', type: 'clock', col: 0, row: 0, size: 's', config: {} }])).toHaveLength(1);
  });
});

describe("spec 'calendar' strictConfig", () => {
  it('menerima daftar valid; tanpa config/notes -> kosong; batas 40 dan teks 80', () => {
    expect(spec.strictConfig({ notes: [n(1), n(2)] })).toEqual({ notes: [n(1), n(2)] });
    expect(spec.strictConfig(undefined)).toEqual({ notes: [] }); expect(spec.strictConfig({})).toEqual({ notes: [] }); expect(spec.strictConfig({ notes: [] })).toEqual({ notes: [] });
    expect(spec.strictConfig({ notes: Array.from({ length: MAX_AGENDA_NOTES }, (_, i) => n(i)) })).not.toBeNull();
    expect(spec.strictConfig({ notes: Array.from({ length: MAX_AGENDA_NOTES + 1 }, (_, i) => n(i)) })).toBeNull();
    expect(spec.strictConfig({ notes: [n(1, { text: 'a'.repeat(MAX_AGENDA_TEXT) })] })).not.toBeNull();
  });
  it.each([
    ['kunci asing di config', { notes: [], x: 1 }], ['notes bukan array', { notes: {} }], ['config array', []],
    ['id duplikat', { notes: [n(1), n(2, { id: n(1).id })] }], ['id salah panjang', { notes: [n(1, { id: 'abc' })] }], ['id huruf besar', { notes: [n(1, { id: 'ABCDEFGH' })] }],
    ['tanggal tidak ada', { notes: [n(1, { date: '2026-02-30' })] }], ['tanggal format lain', { notes: [n(1, { date: '26/11/2026' })] }], ['tanggal bukan string', { notes: [n(1, { date: 5 as never })] }],
    ['teks kosong', { notes: [n(1, { text: '' })] }], ['teks spasi saja', { notes: [n(1, { text: '   ' })] }], ['teks 81 karakter', { notes: [n(1, { text: 'a'.repeat(81) })] }],
    ['teks bukan string', { notes: [n(1, { text: 5 as never })] }], ['karakter kontrol', { notes: [n(1, { text: 'a\u0000b' })] }], ['baris baru', { notes: [n(1, { text: 'a\nb' })] }],
    ['kunci asing di item', { notes: [{ ...n(1), extra: 1 }] }], ['item bersarang array', { notes: [[n(1)]] }], ['item null', { notes: [null] }],
  ])('menolak: %s', (_name, cfg) => { expect(spec.strictConfig(cfg)).toBeNull(); });
  it('menolak __proto__ sebagai kunci (dari JSON.parse)', () => {
    expect(spec.strictConfig(JSON.parse('{"notes":[],"__proto__":{"x":1}}'))).toBeNull();
    expect(spec.strictConfig(JSON.parse('{"notes":[{"id":"abcd1234","date":"2026-01-01","text":"a","__proto__":{"x":1}}]}'))).toBeNull();
  });
});

describe("spec 'calendar' cleanConfig (toleran)", () => {
  it('membuang yang rusak/duplikat, memotong teks, membuang karakter kontrol, membatasi 40', () => {
    const out = spec.cleanConfig({ notes: [n(1), n(1), { id: 'x' }, n(2, { date: '2026-13-01' }), n(3, { text: '  ' }), n(4, { text: 'a\u0001b' + 'c'.repeat(200) }), 5, null] }) as { notes: AgendaNote[] };
    expect(out.notes.map(x => x.id)).toEqual([n(1).id, n(4).id]);
    expect(out.notes[1].text).toBe(('ab' + 'c'.repeat(200)).slice(0, MAX_AGENDA_TEXT));
    expect((spec.cleanConfig({ notes: Array.from({ length: 60 }, (_, i) => n(i)) }) as { notes: unknown[] }).notes).toHaveLength(MAX_AGENDA_NOTES);
    for (const v of [null, undefined, 'x', [], { notes: 'x' }]) expect(spec.cleanConfig(v)).toEqual({ notes: [] });
  });
});

describe('MAX_CONFIG_JSON dinaikkan: kalender 40 agenda x 80 karakter dengan escape JSON terburuk muat', () => {
  it('batas lama (1100) tidak cukup; batas baru cukup untuk worst-case; satu tipe tidak bisa melewati batas', () => {
    const worst = { notes: Array.from({ length: MAX_AGENDA_NOTES }, (_, i) => n(i, { text: '"'.repeat(MAX_AGENDA_TEXT) })) };
    const len = JSON.stringify(worst).length;
    expect(len).toBeGreaterThan(1100);
    expect(len).toBeLessThanOrEqual(MAX_CONFIG_JSON);
    expect(parseStrictWidgets([cal(worst.notes)])).toHaveLength(1);
    expect(parseWidgets([cal(worst.notes)])![0].config).toEqual(worst);
  });
  it('catatan tempel tetap dibatasi 500 karakter walau batas JSON lebih besar', () => {
    expect(parseStrictWidgets([{ id: 'n1', type: 'note', col: 0, row: 0, size: 'm', config: { text: 'a'.repeat(501) } }])).toBeNull();
  });
  it('PUT strict: kalender dengan catatan tidak valid ditolak seluruhnya', () => {
    expect(parseStrictWidgets([cal([n(1), n(1)])])).toBeNull();
    expect(parseStrictWidgets([cal([n(1)])])).toHaveLength(1);
  });
});
