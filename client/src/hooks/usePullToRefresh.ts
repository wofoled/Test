import { useState, useRef, useCallback, useEffect } from "react";

type RefreshStatus = 'idle' | 'pull' | 'release' | 'refreshing';

interface UsePullToRefreshOptions {
  onRefresh: () => Promise<void> | void;
  enabled?: boolean;
  threshold?: number;
  resistance?: number;
}

interface UsePullToRefreshReturn {
  scrollContainerRef: React.RefObject<HTMLDivElement>;
  pullDistance: number;
  isRefreshing: boolean;
  isPulling: boolean;
  refreshStatus: RefreshStatus;
}

export function usePullToRefresh({
  onRefresh,
  enabled = true,
  threshold = 80,
  resistance = 2.5,
}: UsePullToRefreshOptions): UsePullToRefreshReturn {
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const touchStartY = useRef<number>(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isTouchDevice = useRef<boolean>(false);

  useEffect(() => {
    isTouchDevice.current = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }, []);

  const handleTouchStart = useCallback((e: TouchEvent) => {
    if (!enabled || !isTouchDevice.current || isRefreshing) return;

    const scrollContainer = scrollContainerRef.current;
    if (!scrollContainer) return;

    const scrollTop = scrollContainer.scrollTop;

    if (scrollTop === 0) {
      touchStartY.current = e.touches[0].clientY;
      setIsPulling(true);
    }
  }, [enabled, isRefreshing]);

  const handleTouchMove = useCallback((e: TouchEvent) => {
    if (!enabled || !isTouchDevice.current || !isPulling || isRefreshing) return;

    const scrollContainer = scrollContainerRef.current;
    if (!scrollContainer) return;

    const touchY = e.touches[0].clientY;
    const diff = touchY - touchStartY.current;

    if (diff > 0 && scrollContainer.scrollTop === 0) {
      e.preventDefault();
      const distance = Math.min(diff / resistance, threshold * 1.5);
      setPullDistance(distance);
    }
  }, [enabled, isPulling, isRefreshing, resistance, threshold]);

  const handleTouchEnd = useCallback(async () => {
    if (!enabled || !isTouchDevice.current || isRefreshing) {
      setIsPulling(false);
      setPullDistance(0);
      return;
    }

    if (pullDistance >= threshold) {
      setIsRefreshing(true);
      try {
        await onRefresh();
      } finally {
        setTimeout(() => {
          setIsRefreshing(false);
          setPullDistance(0);
          setIsPulling(false);
        }, 500);
      }
    } else {
      setPullDistance(0);
      setIsPulling(false);
    }
  }, [enabled, pullDistance, threshold, onRefresh, isRefreshing]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || !enabled) return;

    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    container.addEventListener('touchmove', handleTouchMove, { passive: false });
    container.addEventListener('touchend', handleTouchEnd, { passive: true });

    return () => {
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
    };
  }, [handleTouchStart, handleTouchMove, handleTouchEnd, enabled]);

  const getRefreshStatus = useCallback((): RefreshStatus => {
    if (isRefreshing) return 'refreshing';
    if (pullDistance >= threshold) return 'release';
    if (pullDistance > 0) return 'pull';
    return 'idle';
  }, [isRefreshing, pullDistance, threshold]);

  return {
    scrollContainerRef,
    pullDistance,
    isRefreshing,
    isPulling,
    refreshStatus: getRefreshStatus(),
  };
}
