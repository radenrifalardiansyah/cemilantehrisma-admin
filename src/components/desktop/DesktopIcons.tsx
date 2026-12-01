import AppTile from './AppTile';
import type { DesktopItem } from './types';
import { useDragReorder } from './use-drag-reorder';

// Ikon di meja (skin Windows): hanya menu berjendela; menu lain ada di menu Mulai.
export default function DesktopIcons({ items, onOpen, onItemContext, onMovePin }: {
  items: DesktopItem[]; onOpen: (item: DesktopItem) => void;
  /** Seret ikon untuk menggeser urutannya (urutan = urutan pin). Kosong = tidak bisa digeser. */
  onMovePin?: (tab: string, target: string, after: boolean) => void;
  /** Klik kanan / tombol Menu pada ikon: membuka menu konteks ikon. */
  onItemContext?: (item: DesktopItem, e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const dnd = useDragReorder(onMovePin, 'y');
  return (
    <div className="dsk-icons">
      {items.map(i => (
        <button key={i.tab} type="button" className="dsk-ico" onClick={() => onOpen(i)} aria-label={`Buka ${i.label}`}
          data-drop={dnd.mark(i.tab)} data-dragging={dnd.dragging === i.tab ? 'true' : undefined} {...dnd.bind(i.tab, true)}
          onContextMenu={onItemContext ? e => { e.preventDefault(); onItemContext(i, e); } : undefined}>
          <AppTile Icon={i.Icon} color={i.color} />
          <span>{i.label}</span>
          {i.badge > 0 && <span className="dsk-badge" aria-hidden="true">{i.badge > 99 ? '99+' : i.badge}</span>}
        </button>
      ))}
    </div>
  );
}
