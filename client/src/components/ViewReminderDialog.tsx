import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Calendar, Clock, FileText } from "lucide-react";
import { sanitizeText } from "@/lib/sanitize";
import type { Reminder } from "@shared/schema";
import { format } from "date-fns";
import { ru } from "date-fns/locale";

interface ViewReminderDialogProps {
  reminder: Reminder | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function ViewReminderDialog({ reminder, open, onOpenChange }: ViewReminderDialogProps) {
  if (!reminder) return null;

  const triggerDate = new Date(reminder.triggerDate);
  const now = new Date();
  const isPast = triggerDate < now;
  const isToday = triggerDate.toDateString() === now.toDateString();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="dialog-view-reminder">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clock className="h-5 w-5" />
            Напоминание
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <h3 className="text-lg font-semibold mb-2">{sanitizeText(reminder.title)}</h3>
            {reminder.description && (
              <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                {sanitizeText(reminder.description)}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm">
              <Calendar className="h-4 w-4 text-muted-foreground" />
              <span className="font-medium">Дата:</span>
              <span>{format(triggerDate, "d MMMM yyyy", { locale: ru })}</span>
            </div>

            <div className="flex items-center gap-2 text-sm">
              <Clock className="h-4 w-4 text-muted-foreground" />
              <span className="font-medium">Время:</span>
              <span>{format(triggerDate, "HH:mm")}</span>
            </div>

            {reminder.linkedNoteId && (
              <div className="flex items-center gap-2 text-sm">
                <FileText className="h-4 w-4 text-muted-foreground" />
                <span className="font-medium">Связано с заметкой</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Badge variant={reminder.enabled ? "default" : "secondary"} data-testid="badge-reminder-status">
              {reminder.enabled ? "Активно" : "Отключено"}
            </Badge>
            {isPast && (
              <Badge variant="destructive" data-testid="badge-reminder-overdue">
                Просрочено
              </Badge>
            )}
            {!isPast && isToday && (
              <Badge variant="default" data-testid="badge-reminder-today">
                Сегодня
              </Badge>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
