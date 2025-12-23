import { useState, memo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StickyNote, Bell, Zap } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const QuickActionsWidget = memo(function QuickActionsWidget() {
  const { toast } = useToast();
  const [noteDialog, setNoteDialog] = useState(false);
  const [reminderDialog, setReminderDialog] = useState(false);

  const [noteData, setNoteData] = useState({ title: "", content: "" });
  const [reminderData, setReminderData] = useState({ title: "", description: "", triggerDate: "" });

  const createNoteMutation = useMutation({
    mutationFn: async (data: { title: string; content: string }) => {
      return apiRequest("POST", "/api/notes", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
      setNoteDialog(false);
      setNoteData({ title: "", content: "" });
      toast({ title: "Заметка создана" });
    },
  });

  const createReminderMutation = useMutation({
    mutationFn: async (data: { title: string; description: string; triggerDate: string }) => {
      return apiRequest("POST", "/api/reminders", {
        ...data,
        triggerDate: new Date(data.triggerDate).toISOString(),
        repeat: "none",
        telegramEnabled: false,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reminders"] });
      setReminderDialog(false);
      setReminderData({ title: "", description: "", triggerDate: "" });
      toast({ title: "Напоминание создано" });
    },
  });

  return (
    <>
      <Card className="h-full flex flex-col" data-testid="widget-quick-actions">
        <CardHeader className="p-2 pb-1 md:p-3 md:pb-2 lg:p-5 lg:pb-3 shrink-0">
          <CardTitle className="text-sm md:text-base lg:text-xl flex items-center gap-2">
            <Zap className="h-4 w-4 md:h-5 md:w-5 lg:h-6 lg:w-6 shrink-0" />
            <span className="truncate">Быстрые действия</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex-1 min-h-0 flex flex-col justify-center gap-1.5 md:gap-2.5 lg:gap-4 p-2 pt-0 md:p-3 md:pt-0 lg:p-5 lg:pt-0">
          <Button
            className="w-full justify-start text-xs sm:text-sm md:text-base lg:text-lg flex-1 lg:min-h-[3.5rem]"
            variant="outline"
            onClick={() => setNoteDialog(true)}
            data-testid="button-quick-note"
          >
            <StickyNote className="h-4 w-4 md:h-5 md:w-5 lg:h-6 lg:w-6 mr-2 shrink-0" />
            <span className="truncate">Новая заметка</span>
          </Button>
          <Button
            className="w-full justify-start text-xs sm:text-sm md:text-base lg:text-lg flex-1 lg:min-h-[3.5rem]"
            variant="outline"
            onClick={() => setReminderDialog(true)}
            data-testid="button-quick-reminder"
          >
            <Bell className="h-4 w-4 md:h-5 md:w-5 lg:h-6 lg:w-6 mr-2 shrink-0" />
            <span className="truncate">Напоминание</span>
          </Button>
        </CardContent>
      </Card>

      <Dialog open={noteDialog} onOpenChange={setNoteDialog}>
        <DialogContent data-testid="dialog-quick-note">
          <DialogHeader>
            <DialogTitle>Создать заметку</DialogTitle>
            <DialogDescription>Быстрое создание новой заметки</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 mt-4">
            <div className="space-y-2">
              <Label htmlFor="note-title">Название</Label>
              <Input
                id="note-title"
                value={noteData.title}
                onChange={(e) => setNoteData({ ...noteData, title: e.target.value })}
                data-testid="input-quick-note-title"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="note-content">Содержание</Label>
              <Textarea
                id="note-content"
                value={noteData.content}
                onChange={(e) => setNoteData({ ...noteData, content: e.target.value })}
                rows={4}
                data-testid="textarea-quick-note-content"
              />
            </div>
            <Button
              onClick={() => createNoteMutation.mutate(noteData)}
              disabled={!noteData.title.trim() || createNoteMutation.isPending}
              className="w-full"
              data-testid="button-create-quick-note"
            >
              Создать
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={reminderDialog} onOpenChange={setReminderDialog}>
        <DialogContent data-testid="dialog-quick-reminder">
          <DialogHeader>
            <DialogTitle>Создать напоминание</DialogTitle>
            <DialogDescription>Быстрое создание напоминания</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 mt-4">
            <div className="space-y-2">
              <Label htmlFor="reminder-title">Название</Label>
              <Input
                id="reminder-title"
                value={reminderData.title}
                onChange={(e) => setReminderData({ ...reminderData, title: e.target.value })}
                data-testid="input-quick-reminder-title"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reminder-description">Описание</Label>
              <Textarea
                id="reminder-description"
                value={reminderData.description}
                onChange={(e) => setReminderData({ ...reminderData, description: e.target.value })}
                rows={3}
                data-testid="textarea-quick-reminder-description"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reminder-date">Дата и время</Label>
              <Input
                id="reminder-date"
                type="datetime-local"
                value={reminderData.triggerDate}
                onChange={(e) => setReminderData({ ...reminderData, triggerDate: e.target.value })}
                data-testid="input-quick-reminder-date"
              />
            </div>
            <Button
              onClick={() => createReminderMutation.mutate(reminderData)}
              disabled={!reminderData.title.trim() || !reminderData.triggerDate || createReminderMutation.isPending}
              className="w-full"
              data-testid="button-create-quick-reminder"
            >
              Создать
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
});

export default QuickActionsWidget;
