import { motion, AnimatePresence } from "framer-motion";
import { RefreshCw } from "lucide-react";

interface PullToRefreshIndicatorProps {
  pullDistance: number;
  refreshStatus: 'idle' | 'pull' | 'release' | 'refreshing';
}

export function PullToRefreshIndicator({ pullDistance, refreshStatus }: PullToRefreshIndicatorProps) {
  const getText = () => {
    switch (refreshStatus) {
      case 'pull':
        return 'Потяните для обновления';
      case 'release':
        return 'Отпустите для обновления';
      case 'refreshing':
        return 'Обновление...';
      default:
        return '';
    }
  };

  const isVisible = refreshStatus !== 'idle';
  const shouldRotate = refreshStatus === 'refreshing';

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ 
            opacity: pullDistance > 0 ? Math.min(pullDistance / 60, 1) : 0,
            y: 0 
          }}
          exit={{ opacity: 0, y: -20 }}
          transition={{ duration: 0.2 }}
          className="absolute top-0 left-0 right-0 z-50 flex flex-col items-center justify-center py-4 bg-background/80 backdrop-blur-sm"
          style={{ 
            height: `${Math.min(pullDistance, 80)}px`,
          }}
        >
          <motion.div
            animate={{ 
              rotate: shouldRotate ? 360 : 0,
            }}
            transition={{
              duration: shouldRotate ? 1 : 0,
              repeat: shouldRotate ? Infinity : 0,
              ease: "linear",
            }}
            className="mb-1"
          >
            <RefreshCw 
              className={`w-5 h-5 ${refreshStatus === 'refreshing' ? 'text-primary' : 'text-muted-foreground'}`}
            />
          </motion.div>
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="text-xs text-muted-foreground font-medium"
          >
            {getText()}
          </motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
