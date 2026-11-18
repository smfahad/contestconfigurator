import { createContext, useContext, useState, type DragEvent } from 'react';
import type { Element } from '@cc/rule-engine';

/*
 * Drag and drop for the rule builder. Palette elements travel as JSON under ELEMENT;
 * chips being moved inside a canvas travel as their token id under CHIP. Browsers only
 * reveal the payload on drop, so what's being dragged is also kept in context to light up
 * the places it can go.
 */

export const ELEMENT = 'application/x-rule-element';
export const CHIP = 'application/x-rule-chip';

export type Dragging = { el: Element } | { chip: string } | null;
interface DragState { dragging: Dragging; setDragging: (d: Dragging) => void }
export const DragCtx = createContext<DragState>({ dragging: null, setDragging: () => {} });
export const useDrag = () => useContext(DragCtx);

// The first dragover can arrive before React re-renders with the new state, so event
// handlers read what's being dragged from here; the state only drives the highlighting.
let current: Dragging = null;
export const currentDrag = () => current;

export function useDragState(): DragState {
  const [dragging, setState] = useState<Dragging>(null);
  return { dragging, setDragging: (d: Dragging) => { current = d; setState(d); } };
}

export function readElement(e: DragEvent): Element | null {
  try { return JSON.parse(e.dataTransfer.getData(ELEMENT)) as Element; } catch { return null; }
}

/** Props for something people can drag out of the palette */
export function useDragElement(el: Element) {
  const { setDragging } = useDrag();
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.setData(ELEMENT, JSON.stringify(el));
      e.dataTransfer.effectAllowed = 'copy';
      setDragging({ el });
    },
    onDragEnd: () => setDragging(null),
  };
}

/** Props and state for a drop target. accepts() decides whether it lights up and takes the drop. */
export function useDropTarget(accepts: (el: Element) => boolean, onDrop: (el: Element) => void) {
  const { dragging, setDragging } = useDrag();
  const [over, setOver] = useState(false);
  const can = !!dragging && 'el' in dragging && accepts(dragging.el);
  const canNow = () => { const d = currentDrag(); return !!d && 'el' in d && accepts(d.el); };
  const enter = (e: DragEvent) => { if (!canNow()) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; if (!over) setOver(true); };
  return {
    can,
    over: can && over,
    props: {
      onDragEnter: enter,
      onDragOver: enter,
      onDragLeave: (e: DragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver(false); },
      onDrop: (e: DragEvent) => {
        if (!canNow()) return;
        e.preventDefault(); e.stopPropagation();
        setOver(false);
        const el = readElement(e);
        setDragging(null);
        if (el) onDrop(el);
      },
    },
  };
}
