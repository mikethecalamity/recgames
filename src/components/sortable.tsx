"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DraggableSyntheticListeners,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useId, useState, type ReactNode } from "react";

/**
 * Drag to reorder, like RecDraft's queue: at once with a mouse; on a phone, hold a row 0.3 s until it buzzes (a quick
 * swipe still scrolls). Wraps a list of SortableItems.
 */
export function SortableList<T extends string>({
  ids,
  onReorder,
  children,
}: {
  ids: T[];
  onReorder: (ids: T[]) => void;
  children: ReactNode;
}) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  return (
    <DndContext
      id={useId()}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={() => navigator.vibrate?.(25)}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id) onReorder(arrayMove(ids, ids.indexOf(active.id as T), ids.indexOf(over.id as T)));
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

/** One row, given its ⠿ grip to place. The whole row drags, or only the grip (`byGrip`, for rows with boxes to type in). */
export function SortableItem({
  id,
  label,
  byGrip = false,
  disabled = false,
  className = "",
  children,
}: {
  id: string;
  label: string;
  byGrip?: boolean;
  disabled?: boolean;
  className?: string;
  children: (grip: ReactNode) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  const { onKeyDown, ...pointer } = (listeners ?? {}) as NonNullable<DraggableSyntheticListeners>;
  // No text selection or iPhone copy menu while holding
  const hold = "cursor-grab select-none [-webkit-touch-callout:none] active:cursor-grabbing";
  return (
    <li
      ref={setNodeRef}
      {...(byGrip ? {} : pointer)}
      style={{ transform: transform ? `translate3d(0, ${Math.round(transform.y)}px, 0)` : undefined, transition }}
      className={`${className} ${byGrip || disabled ? "" : hold} ${
        isDragging ? "relative z-10 rounded-lg bg-white shadow-lg ring-2 ring-emerald-500 dark:bg-neutral-950" : ""
      }`}
    >
      {children(
        <span
          ref={setActivatorNodeRef}
          {...attributes}
          {...(byGrip ? pointer : {})}
          onKeyDown={onKeyDown as React.KeyboardEventHandler | undefined}
          aria-label={`Drag ${label}`}
          className={`shrink-0 rounded px-1 text-lg leading-none text-neutral-400 ${disabled ? "opacity-30" : hold}`}
        >
          ⠿
        </span>,
      )}
    </li>
  );
}

/** A server list shown in the order just picked, until the page brings the saved one. */
export function useReordered<T extends { id: string }>(list: T[]): [T[], (ids: string[] | null) => void] {
  const [moved, setMoved] = useState<{ from: T[]; ids: string[] } | null>(null);
  const shown = moved?.from === list ? moved.ids.flatMap((id) => list.find((x) => x.id === id) ?? []) : list;
  return [shown, (ids) => setMoved(ids && { from: list, ids })];
}
