import { useVirtualizer, VirtualItem } from '@tanstack/react-virtual';
import { RefObject, useMemo } from 'react';

export interface UseVirtualizedListOptions<T = any> {
  items: T[];
  itemHeight: number;
  containerRef: RefObject<HTMLElement>;
  overscan?: number;
  columns?: number;
}

export interface VirtualizedListResult<T = any> {
  virtualizer: ReturnType<typeof useVirtualizer<HTMLElement, Element>>;
  virtualItems: VirtualItem[];
  totalSize: number;
  getItemsForRow: (rowIndex: number) => T[];
}

export function useVirtualizedList<T = any>({
  items,
  itemHeight,
  containerRef,
  overscan = 5,
  columns = 1,
}: UseVirtualizedListOptions<T>): VirtualizedListResult<T> {
  const rowCount = useMemo(() => {
    if (columns > 1) {
      return Math.ceil(items.length / columns);
    }
    return items.length;
  }, [items.length, columns]);

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => containerRef.current,
    estimateSize: () => itemHeight,
    overscan,
  });

  const virtualItems = virtualizer.getVirtualItems();

  const getItemsForRow = (rowIndex: number): T[] => {
    if (columns === 1) {
      return [items[rowIndex]];
    }
    const startIndex = rowIndex * columns;
    const endIndex = Math.min(startIndex + columns, items.length);
    return items.slice(startIndex, endIndex);
  };

  return {
    virtualizer,
    virtualItems,
    totalSize: virtualizer.getTotalSize(),
    getItemsForRow,
  };
}

export type { VirtualItem };
