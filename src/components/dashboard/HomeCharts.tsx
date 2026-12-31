'use client';

import { AreaChart, Area, ComposedChart, Bar, Line, ReferenceLine, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer } from 'recharts';
import { formatRp } from '@/lib/format';
import { shortDate } from '@/lib/short-date';

// ─── Chart dashboard (Recharts, gaya sama dengan Laporan Keuangan) ────────────
const compactNumber = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)} jt`;
  if (abs >= 1_000) return `${+(n / 1_000).toFixed(abs >= 10_000 ? 0 : 1)} rb`;
  return String(n);
};

const chartTooltipBox: React.CSSProperties = {
  background: 'var(--text-primary)', color: 'white', padding: '10px 12px', borderRadius: 12,
  fontSize: 11, boxShadow: '0 8px 24px rgba(0,0,0,0.28)', display: 'grid', gap: 5, minWidth: 170,
};
const chartTooltipRow = (color: string, name: string, value: string) => (
  <div key={name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, opacity: 0.85 }}>
      <span style={{ width: 8, height: 8, borderRadius: 4, background: color, display: 'inline-block' }} />{name}
    </span>
    <span style={{ fontWeight: 700 }}>{value}</span>
  </div>
);

export type TrendPoint = { date: string; kasir: number; online: number; konsinyasi: number; lain: number; count: number };

const OMZET_SERIES = [
  { key: 'kasir', name: 'Kasir', color: '#D4691E' },
  { key: 'online', name: 'Online', color: '#7C3AED' },
  { key: 'konsinyasi', name: 'Konsinyasi', color: '#0284C7' },
  { key: 'lain', name: 'Pendapatan Lain', color: '#059669' },
] as const;

function RevenueTooltip({ active, payload, label }: { active?: boolean; payload?: { payload?: TrendPoint }[]; label?: string }) {
  const d = payload?.[0]?.payload;
  if (!active || !d) return null;
  return (
    <div style={chartTooltipBox}>
      <div style={{ opacity: 0.65, fontWeight: 700 }}>{label ? shortDate(label) : ''}</div>
      {OMZET_SERIES.map(sr => chartTooltipRow(sr.color, sr.name, formatRp(d[sr.key])))}
      {chartTooltipRow('#FFFFFF', 'Total', formatRp(d.kasir + d.online + d.konsinyasi + d.lain))}
      {d.count > 0 && chartTooltipRow('#FDBA74', 'Transaksi kasir', `${d.count}x`)}
    </div>
  );
}

export function RevenueChart({ data }: { data: TrendPoint[] }) {
  if (data.length === 0) return null;
  const showDots = data.length <= 31;
  // Area TIDAK ditumpuk: tiap garis menunjukkan nilainya sendiri. (Kalau ditumpuk, sumber bernilai 0 tertimpa
  // garis sumber di atasnya sehingga omzet kasir tampak seperti omzet online.)
  return (
    <div>
      <div style={{ width: '100%', height: 240 }}>
        <ResponsiveContainer>
          <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              {OMZET_SERIES.map(sr => (
                <linearGradient key={sr.key} id={`dashFill-${sr.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={sr.color} stopOpacity={0.25} />
                  <stop offset="100%" stopColor={sr.color} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
            <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
              axisLine={false} tickLine={false} minTickGap={24} tickMargin={8} />
            <YAxis tickFormatter={compactNumber} tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
              axisLine={false} tickLine={false} width={48} tickCount={5} />
            <RechartsTooltip content={<RevenueTooltip />} cursor={{ stroke: 'var(--border)', strokeWidth: 1.5, strokeDasharray: '4 4' }} />
            {OMZET_SERIES.map(sr => (
              <Area key={sr.key} type="monotone" dataKey={sr.key} name={sr.name} stroke={sr.color} strokeWidth={3}
                fill={`url(#dashFill-${sr.key})`} dot={showDots ? { r: 3, strokeWidth: 2, stroke: '#fff', fill: sr.color } : false}
                activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff', fill: sr.color }} />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap items-center gap-4 mt-2">
        {OMZET_SERIES.map(sr => (
          <span key={sr.key} className="flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: sr.color }} /> {sr.name}
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── Pageview Chart — batang pageview + garis pengunjung unik, SATU sumbu ────
// (pengunjung unik selalu ≤ pageview, jadi aman berbagi skala; versi lama menormalkan
// dua skala berbeda sehingga garisnya bisa menyesatkan.)
function PageviewTooltip({ active, payload, label }: { active?: boolean; payload?: { dataKey?: string; value?: number }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const views = payload.find(p => p.dataKey === 'views')?.value ?? 0;
  const visitors = payload.find(p => p.dataKey === 'visitors')?.value ?? 0;
  const dt = label ? new Date(label) : null;
  const title = dt && !isNaN(dt.getTime())
    ? dt.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' })
    : (label ?? '');
  return (
    <div style={chartTooltipBox}>
      <div style={{ opacity: 0.65, fontWeight: 700 }}>{title}</div>
      {chartTooltipRow('#38BDF8', 'Pageview', String(views))}
      {chartTooltipRow('#A78BFA', 'Pengunjung unik', String(visitors))}
    </div>
  );
}

export function PageviewChart({ data }: { data: { date: string; views: number; visitors: number }[] }) {
  const n = data.length;
  if (n === 0) return null;
  const avgViews = data.reduce((s, d) => s + d.views, 0) / n;
  return (
    <div>
      <div style={{ width: '100%', height: 240 }}>
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
            <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
              axisLine={false} tickLine={false} minTickGap={24} tickMargin={8} />
            <YAxis tickFormatter={compactNumber} tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
              axisLine={false} tickLine={false} width={40} allowDecimals={false} tickCount={5} />
            <RechartsTooltip content={<PageviewTooltip />} cursor={{ fill: 'var(--border-2)', fillOpacity: 0.5 }} />
            {avgViews > 0 && <ReferenceLine y={avgViews} stroke="#0284C7" strokeOpacity={0.5} strokeDasharray="5 4" />}
            <Bar dataKey="views" name="Pageview" fill="#0284C7" fillOpacity={0.85} radius={[4, 4, 0, 0]} maxBarSize={28} />
            <Line type="monotone" dataKey="visitors" name="Pengunjung unik" stroke="#7C3AED" strokeWidth={3}
              dot={{ r: 3.5, strokeWidth: 2, stroke: '#fff', fill: '#7C3AED' }} activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff', fill: '#7C3AED' }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="flex items-center gap-4 mt-2">
        <span className="flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          <span className="w-2.5 h-2.5 rounded-[3px] inline-block" style={{ background: '#0284C7' }} /> Pageview
        </span>
        <span className="flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: '#7C3AED' }} /> Pengunjung unik
        </span>
        <span className="flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          <span className="w-2.5 h-[2px] inline-block" style={{ background: '#0284C7', opacity: 0.45 }} /> Rata-rata
        </span>
      </div>
    </div>
  );
}
