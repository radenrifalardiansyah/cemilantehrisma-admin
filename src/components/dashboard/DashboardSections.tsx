'use client';

import type { ReactNode } from 'react';
import { useWindowSections, type SectionIcon } from '@/lib/WindowSectionsContext';

/** Sub-view aktif yang sudah tidak ada di daftar (mis. izin Lapak dicabut saat jendela terbuka) kembali ke sub-view pertama. */
export function resolveSubView<T extends string>(active: T, items: { id: string }[], fallback: T): T {
  return items.some(t => t.id === active) ? active : fallback;
}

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
