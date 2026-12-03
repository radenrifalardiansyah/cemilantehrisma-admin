'use client';

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import ContextMenu, { type MenuItem } from '@/components/desktop/ContextMenu';
import Tooltip from '@/components/Tooltip';
import '@/components/desktop/desktop.css'; // gaya .dsk-ctx; dimuat di sini juga karena mode Klasik tidak memuat DesktopShell

export type { MenuItem };

// Menu "⋯" untuk baris/kartu daftar. Memakai ulang ContextMenu (panah, Home/End, Enter/Spasi, Esc, klik di luar, fokus kembali ke pemicu)
// yang dirender di portal ke <body>, jadi tidak terpotong overflow kartu dan tidak ikut transform jendela desktop.
export default function ActionMenu({ items, label = 'Aksi lainnya', menuLabel, disabled, testId }: {
  items: MenuItem[]; label?: string; menuLabel?: string; disabled?: boolean; testId?: string;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pt, setPt] = useState<{ x: number; y: number; top: number; trigger: HTMLElement } | null>(null);
  // Klik pemicu saat menu terbuka: pointerdown sudah menutupnya (klik di luar), jadi klik berikutnya tidak boleh membukanya lagi.
  const wasOpenOnDown = useRef(false);

  const openMenu = () => {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPt({ x: r.right, y: r.bottom + 4, top: r.top - 4, trigger: el });
  };

  return (
    <>
      <Tooltip label={label}>
        <button ref={btnRef} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={pt !== null} disabled={disabled} data-testid={testId}
          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 disabled:opacity-40"
          style={{ background: pt ? 'var(--accent-bg)' : 'var(--surface-2)', color: pt ? 'var(--accent)' : 'var(--text-secondary)' }}
          onPointerDown={() => { wasOpenOnDown.current = pt !== null; }}
          onClick={() => { if (wasOpenOnDown.current) { wasOpenOnDown.current = false; return; } if (pt) setPt(null); else openMenu(); }}
          onKeyDown={e => { if (e.key === 'ArrowDown' && !pt) { e.preventDefault(); openMenu(); } }}>
          <MoreHorizontal size={14} />
        </button>
      </Tooltip>
      {pt && typeof document !== 'undefined' && createPortal(
        // Event portal ikut menggelembung ke ancestor React (mis. pintasan jendela): tahan keydown di sini.
        <div onKeyDown={e => e.stopPropagation()}>
          <ContextMenu x={pt.x} y={pt.y} align="right" anchorTop={pt.top} items={items} label={menuLabel ?? label}
            returnFocus={pt.trigger} onClose={() => setPt(null)} />
        </div>,
        document.body,
      )}
    </>
  );
}
