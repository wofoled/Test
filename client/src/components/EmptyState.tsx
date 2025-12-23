import { motion } from "framer-motion";
import { LucideIcon, Lightbulb } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  hint?: string;
}

export function EmptyState({ 
  icon: Icon, 
  title, 
  description, 
  actionLabel, 
  onAction,
  hint
}: EmptyStateProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      data-testid="empty-state"
      className="flex-1"
    >
      <Card className="flex-1 flex items-center justify-center border-dashed">
        <CardContent className="flex flex-col items-center justify-center py-16 px-6 text-center max-w-md">
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.2, ease: "easeOut" }}
            className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center mb-6"
          >
            <Icon className="w-10 h-10 text-primary" data-testid="empty-state-icon" />
          </motion.div>
          <motion.h3 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.3 }}
            className="text-xl font-semibold mb-3" 
            data-testid="empty-state-title"
          >
            {title}
          </motion.h3>
          <motion.p 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.4 }}
            className="text-sm text-muted-foreground mb-6 leading-relaxed" 
            data-testid="empty-state-description"
          >
            {description}
          </motion.p>
          {actionLabel && onAction && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.5 }}
            >
              <Button onClick={onAction} size="lg" data-testid="empty-state-action">
                {actionLabel}
              </Button>
            </motion.div>
          )}
          {hint && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.5, delay: 0.6 }}
              className="flex items-center gap-2 text-xs text-muted-foreground mt-6 italic"
              data-testid="empty-state-hint"
            >
              <Lightbulb className="w-3 h-3" />
              <span>{hint}</span>
            </motion.div>
          )}
        </CardContent>
      </Card>
    </motion.div>
  );
}
