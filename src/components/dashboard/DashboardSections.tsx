'use client';

import type { ReactNode } from 'react';
import { useWindowSections, type SectionIcon } from '@/lib/WindowSectionsContext';

interface Props {
  items: { id: string; label: string; Icon: SectionIcon }[];
  active: string;
  onSelect: (id: string) => void;
  /** inSidebar true = sub-view tampil di sidebar jendela; konten harus menyembunyikan bar sub-tabnya sendiri. */
  children: (inSidebar: boolean) => ReactNode;
}

/**
 * Pembungkus Analitik (Dashboard): mendaftarkan sub-view ke sidebar jendela. Harus komponen sendiri karena page.tsx
 * berada di atas penyedia konteks jendela. Selalu ter-render (juga saat muatan awal) agar sidebar tidak menunggu.
 */
export default function DashboardSections({ items, active, onSelect, children }: Props) {
  const sections = useWindowSections({
    label: 'Sub-menu Analitik',
    groups: [{ id: 'analitik', items: items.map(t => ({ id: t.id, label: t.label, Icon: t.Icon })) }],
    activeId: active, onSelect, title: items.find(t => t.id === active)?.label,
  });
  return <>{children(sections.inSidebar)}</>;
}
