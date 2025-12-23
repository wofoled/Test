import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Bell, Clock } from "lucide-react";
import { sanitizeText } from "@/lib/sanitize";
import { memo, useState } from "react";
import type { Reminder } from "@shared/schema";
import ViewReminderDialog from "@/components/ViewReminderDialog";

interface RemindersWidgetProps {
  limit?: number;
}

const RemindersWidget = memo(function RemindersWidget({ limit = 5 }: RemindersWidgetProps) {
  const [selectedReminder, setSelectedReminder] = useState<Reminder | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const { data: reminders = [] } = useQuery<Reminder[]>({
    queryKey: ["/api/reminders"],
  });

  const activeReminders = reminders
    .filter((reminder) => reminder.enabled)
    .sort((a, b) => new Date(a.triggerDate).getTime() - new Date(b.triggerDate).getTime())
    .slice(0, limit);

  const handleReminderClick = (reminder: Reminder) => {
    setSelectedReminder(reminder);
    setDialogOpen(true);
  };

  const getTimeUntilTrigger = (triggerDate: Date | string) => {
    const now = new Date();
    const trigger = new Date(triggerDate);
    const diff = trigger.getTime() - now.getTime();
    
    if (diff < 0) return "Просрочено";
    
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    
    if (days > 0) return `${days}д ${hours}ч`;
    if (hours > 0) return `${hours}ч ${minutes}м`;
    return `${minutes}м`;
  };

  const getStatusBadge = (triggerDate: Date | string) => {
    const now = new Date();
    const trigger = new Date(triggerDate);
    const diff = trigger.getTime() - now.getTime();
    
    if (diff < 0) return { variant: "destructive" as const, label: "!" };
    if (diff < 1000 * 60 * 60) return { variant: "default" as const, label: "Скоро" };
    if (diff < 1000 * 60 * 60 * 24) return { variant: "secondary" as const, label: "Сегодня" };
    return { variant: "outline" as const, label: "" };
  };

  return (
    <Card className="h-full flex flex-col" data-testid="widget-reminders">
      <CardHeader className="pb-2 md:pb-3 shrink-0">
        <CardTitle className="text-sm sm:text-base md:text-lg flex items-center gap-2">
          <Bell className="h-4 w-4 md:h-5 md:w-5 shrink-0" />
          <span className="truncate">Напоминания</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex-1 min-h-0 overflow-hidden p-3 md:p-4 pt-0">
        {activeReminders.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center" data-testid="empty-state-reminders">
            <div className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-muted flex items-center justify-center mb-2">
              <Clock className="w-5 h-5 md:w-6 md:h-6 text-muted-foreground" />
            </div>
            <p className="text-sm md:text-base font-medium mb-1">Нет напоминаний</p>
            <p className="text-xs md:text-sm text-muted-foreground">
              Создайте напоминание
            </p>
          </div>
        ) : (
          <ScrollArea className="h-full">
            <div className="space-y-2 md:space-y-3 pr-2">
              {activeReminders.map((reminder) => {
                const statusBadge = getStatusBadge(reminder.triggerDate);
                return (
                  <div
                    key={reminder.id}
                    className="p-2 md:p-3 lg:p-4 rounded-md hover-elevate active-elevate-2 cursor-pointer border"
                    onClick={() => handleReminderClick(reminder)}
                    data-testid={`reminder-item-${reminder.id}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <h4 className="font-medium text-sm md:text-base truncate">{sanitizeText(reminder.title)}</h4>
                        <p className="text-xs md:text-sm text-muted-foreground mt-1 md:mt-1.5" data-testid={`reminder-time-${reminder.id}`}>
                          {getTimeUntilTrigger(reminder.triggerDate)}
                        </p>
                      </div>
                      {statusBadge.label && (
                        <Badge 
                          variant={statusBadge.variant} 
                          className="text-[10px] md:text-xs px-1.5 md:px-2 py-0 md:py-0.5 shrink-0"
                          data-testid={`reminder-status-${reminder.id}`}
                        >
                          {statusBadge.label}
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        )}
      </CardContent>

      <ViewReminderDialog 
        reminder={selectedReminder} 
        open={dialogOpen} 
        onOpenChange={setDialogOpen}
      />
    </Card>
  );
});

export default RemindersWidget;
