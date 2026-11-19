import { useState, useSyncExternalStore, type DragEvent } from 'react';
import type { AggFn, ValueType } from '@cc/rule-engine';

/*
 * Drag and drop for the rule builder, on the browser's own drag events. The item being dragged is kept
 * here because a drag-over event can't read the dragged data, and every drop target needs it to decide
 * whether it accepts the item (and to light up while something it accepts is being dragged).
 */

export type DragItem =
  | { kind: 'field'; name: string }
  | { kind: 'op'; op: string }
  | { kind: 'mode'; mode: 'ALL' | 'ANY' | 'NONE' }
  /** choice is what `become()` takes: "lit:NUMBER", "param:contest.start_date", "fn:ADD" or "case" */
  | { kind: 'expr'; choice: string; returns: ValueType | 'T' }
  | { kind: 'agg'; fn: AggFn }
  /** A formula condition: two formulas compared (D-061) */
  | { kind: 'compare' };

let current: DragItem | null = null;
const subs = new Set<() => void>();
const set = (item: DragItem | null) => { current = item; subs.forEach(f => f()); };

export const useDragging = () => useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb); }; }, () => current);

export const dragProps = (item: DragItem) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => {
    e.dataTransfer.setData('text/plain', JSON.stringify(item)); // Firefox won't start a drag without data
    e.dataTransfer.effectAllowed = 'copy';
    set(item);
  },
  onDragEnd: () => set(null),
});

/**
 * Makes an element a drop target. `accepts` says which dragged items it takes; the innermost target
 * that accepts wins, so a condition can take an operator while its group takes a new condition.
 */
export function useDropZone(accepts: (i: DragItem) => boolean, onDrop: (i: DragItem) => void) {
  const dragging = useDragging();
  const [over, setOver] = useState(false);
  const shown = !!dragging && accepts(dragging);
  // Handlers read the live item, not the rendered one, so a quick drop right after the drag starts still lands
  const takes = () => (current && accepts(current) ? current : null);
  return {
    cls: shown ? (over ? ' dz-ok dz-over' : ' dz-ok') : '',
    props: {
      onDragOver: (e: DragEvent) => {
        if (!takes()) return;
        e.preventDefault(); e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        if (!over) setOver(true);
      },
      onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); },
      onDrop: (e: DragEvent) => {
        const item = takes();
        if (!item) return;
        e.preventDefault(); e.stopPropagation();
        setOver(false);
        set(null);
        onDrop(item);
      },
    },
  };
}
