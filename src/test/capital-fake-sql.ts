// DB palsu in-memory untuk tes route Sumber Modal: mencocokkan teks SQL dan menerapkannya ke state.
// Membuktikan keputusan route/logika (400/404/409, rollback) dan SQL yang dijalankan, BUKAN perilaku
// advisory lock / `for update` / indeks unik Postgres sungguhan.

export interface FakeEntry {
  id: string; type: 'modal' | 'prive'; amount: number; date: string; note: string | null;
  wallet_id: string | null; source_id: string | null; is_adjustment: boolean; created_at: Date; updated_at: Date | null;
}
export interface FakeSource { id: string; name: string; sort_order: number }

export const fake = {
  sources: [] as FakeSource[],
  entries: [] as FakeEntry[],
  locks: [] as string[],
  queries: [] as string[],
  reset() { this.sources = []; this.entries = []; this.locks = []; this.queries = []; },
  addSource(id: string, name: string, sort = 0) { this.sources.push({ id, name, sort_order: sort }); },
  addEntry(e: Partial<FakeEntry> & { id: string }) {
    this.entries.push({ type: 'modal', amount: 0, date: '2026-12-01', note: '', wallet_id: null, source_id: null, is_adjustment: false, created_at: new Date(), updated_at: null, ...e });
  },
  remaining(sourceId: string) {
    return this.entries.filter(e => e.source_id === sourceId).reduce((a, e) => a + (e.type === 'prive' ? -e.amount : e.amount), 0);
  },
  sql: null as unknown as ReturnType<typeof makeSql>,
};

const norm = (s: string[]) => s.join('?').replace(/\s+/g, ' ').trim();
const idsOf = (v: unknown) => ((v as { helper: string[] }).helper);

function makeSql() {
  const run = (strings: TemplateStringsArray | unknown[], ...v: unknown[]): unknown => {
    if (!(strings as { raw?: unknown }).raw) return { helper: strings };
    const t = norm(strings as unknown as string[]);
    fake.queries.push(t);
    const ok = (rows: unknown[] = []) => Promise.resolve(rows);

    if (t.startsWith('select pg_advisory_xact_lock')) { fake.locks.push(String(v[0])); return ok(); }
    // sumber
    if (t === 'select name from capital_sources where id = ?') { const s = fake.sources.find(x => x.id === v[0]); return ok(s ? [{ name: s.name }] : []); }
    if (t === 'select id, name from capital_sources') return ok(fake.sources.map(s => ({ id: s.id, name: s.name })));
    if (t.startsWith('select id, name, sort_order from capital_sources')) return ok([...fake.sources].sort((a, b) => a.sort_order - b.sort_order));
    if (t.includes('from capital_entries where (not is_adjustment or source_id is not null) group by source_id, type')) {
      const g = new Map<string, { source_id: string | null; type: string; total: number; n: number }>();
      for (const e of fake.entries.filter(x => !x.is_adjustment || x.source_id !== null)) {
        const k = `${e.source_id}|${e.type}`;
        const r = g.get(k) ?? { source_id: e.source_id, type: e.type, total: 0, n: 0 };
        r.total += e.amount; r.n += 1; g.set(k, r);
      }
      return ok([...g.values()].map(r => ({ ...r, total: String(r.total) })));
    }
    if (t.startsWith('select 1 from capital_sources where lower(name) = lower(?)')) {
      const dup = fake.sources.find(s => s.name.toLowerCase() === String(v[0]).toLowerCase() && (v.length < 2 || s.id !== v[1]));
      return ok(dup ? [{ '?column?': 1 }] : []);
    }
    if (t.startsWith('select coalesce(max(sort_order)')) return ok([{ next: Math.max(0, ...fake.sources.map(s => s.sort_order)) + 1 }]);
    if (t.startsWith('insert into capital_sources')) { fake.sources.push({ id: String(v[0]), name: String(v[1]), sort_order: Number(v[2]) }); return ok(); }
    if (t.startsWith('update capital_sources set name')) { const s = fake.sources.find(x => x.id === v[1]); if (s) s.name = String(v[0]); return ok(); }
    if (t === 'select count(*)::int as n from capital_entries where source_id = ?') return ok([{ n: fake.entries.filter(e => e.source_id === v[0]).length }]);
    if (t.startsWith('delete from capital_sources')) { fake.sources = fake.sources.filter(s => s.id !== v[0]); return ok(); }
    // sisa sumber
    if (t.includes("select coalesce(sum(case when type = 'prive' then -amount else amount end), 0) as remaining")) {
      const [sid, excl] = v;
      const sum = fake.entries.filter(e => e.source_id === sid && e.id !== excl)
        .reduce((a, e) => a + (e.type === 'prive' ? -e.amount : e.amount), 0);
      return ok([{ remaining: String(sum) }]);
    }
    // entri
    if (t === 'select * from capital_entries where id = ? for update') { const e = fake.entries.find(x => x.id === v[0]); return ok(e ? [{ ...e, amount: String(e.amount) }] : []); }
    if (t === 'select * from capital_entries order by date desc') return ok(fake.entries.map(e => ({ ...e, amount: String(e.amount) })));
    if (t.includes('from capital_entries where id in ? order by id for update')) {
      const ids = idsOf(v[0]);
      return ok(fake.entries.filter(e => ids.includes(e.id)).sort((a, b) => a.id.localeCompare(b.id)).map(e => ({ ...e })));
    }
    if (t.startsWith('insert into capital_entries')) {
      const [id, type, amount, date, note, wallet_id, source_id, is_adjustment] = v as [string, 'modal' | 'prive', number, string, string, string | null, string | null, boolean];
      fake.addEntry({ id, type, amount, date, note, wallet_id, source_id, is_adjustment });
      return ok();
    }
    if (t.startsWith('update capital_entries set type = ?')) {
      const [type, amount, date, note, wallet_id, source_id, id] = v as [ 'modal' | 'prive', number, string, string, string | null, string | null, string];
      const e = fake.entries.find(x => x.id === id); if (e) Object.assign(e, { type, amount, date, note, wallet_id, source_id });
      return ok();
    }
    if (t.startsWith('update capital_entries set source_id = ?')) {
      const ids = idsOf(v[1]); fake.entries.forEach(e => { if (ids.includes(e.id)) e.source_id = String(v[0]); }); return ok();
    }
    if (t === 'delete from capital_entries where id = ?') { fake.entries = fake.entries.filter(e => e.id !== v[0]); return ok(); }
    if (t === 'delete from capital_entries where id in ?') { const ids = idsOf(v[0]); fake.entries = fake.entries.filter(e => !ids.includes(e.id)); return ok(); }
    throw new Error(`Query tak dikenal oleh fake: ${t}`);
  };
  // Transaksi: rollback state bila callback melempar.
  const begin = async (cb: (t: unknown) => unknown) => {
    const snap = { sources: fake.sources.map(s => ({ ...s })), entries: fake.entries.map(e => ({ ...e })) };
    try { return await cb(run); } catch (err) { fake.sources = snap.sources; fake.entries = snap.entries; throw err; }
  };
  return Object.assign(run, { begin });
}
fake.sql = makeSql();
