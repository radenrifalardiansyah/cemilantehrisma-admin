import { CalendarClock, CalendarDays, CalendarRange, Sun } from 'lucide-react';
import { PERIOD_OPTIONS, type PeriodKey } from '@/lib/period';
import type { SectionGroup } from '@/lib/WindowSectionsContext';

const ICONS = { today: Sun, '7d': CalendarDays, '30d': CalendarDays, month: CalendarRange, year: CalendarRange, custom: CalendarClock } as const;

/** Grup sidebar jendela "Periode": satu item per preset PERIOD_OPTIONS (id = PeriodKey). Tanggal kustom tetap di konten. */
export const periodSectionGroups = (): SectionGroup[] => [
  { id: 'periode', label: 'Periode', items: PERIOD_OPTIONS.map(p => ({ id: p.id, label: p.label, Icon: ICONS[p.id] })) },
];
export const periodTitle = (period: PeriodKey) => PERIOD_OPTIONS.find(p => p.id === period)?.label;
