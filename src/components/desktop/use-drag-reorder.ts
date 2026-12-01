import { useState } from 'react';

type Bound = {
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
  onDragOver?: (e: React.DragEvent<HTMLElement>) => void;
  onDrop?: (e: React.DragEvent<HTMLElement>) => void;
};

/**
 * Seret-untuk-mengurutkan (HTML5 drag and drop) untuk ikon dock / ikon meja. `axis` = arah susunan (x: dock, y: ikon meja yang tersusun
 * per kolom). Hanya item `canDrag` (disematkan) yang bisa diseret dan menjadi sasaran. Tanpa `onMove`, tidak ada perilaku seret sama sekali.
 */
export function useDragReorder(onMove: ((tab: string, target: string, after: boolean) => void) | undefined, axis: 'x' | 'y') {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ tab: string; after: boolean } | null>(null);
  const clear = () => { setDrag(null); setOver(null); };

  const bind = (tab: string, canDrag: boolean): Bound => {
    if (!onMove) return {};
    return {
      draggable: canDrag,
      onDragStart: e => {
        if (!canDrag) return;
        e.dataTransfer.setData('text/plain', tab);
        e.dataTransfer.effectAllowed = 'move';
        setDrag(tab);
      },
      onDragEnd: clear,
      onDragOver: e => {
        if (!drag || !canDrag || drag === tab) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const r = e.currentTarget.getBoundingClientRect();
        const after = axis === 'x' ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
        setOver(o => (o && o.tab === tab && o.after === after ? o : { tab, after }));
      },
      onDrop: e => {
        if (!drag || !canDrag || drag === tab) return;
        e.preventDefault();
        onMove(drag, tab, over?.tab === tab ? over.after : false);
        clear();
      },
    };
  };
  const mark = (tab: string): 'before' | 'after' | undefined => (over && over.tab === tab ? (over.after ? 'after' : 'before') : undefined);
  return { bind, mark, dragging: drag };
}
