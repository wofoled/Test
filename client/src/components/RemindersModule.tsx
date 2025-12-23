import { useState, useRef, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Plus, Trash2, Edit, Search, Loader2, Bell, BellOff, Filter, Calendar } from "lucide-react";
import { EmptyState } from "./EmptyState";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { SkeletonCard } from "@/components/ui/skeleton";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { sanitizeText } from "@/lib/sanitize";
import { useVirtualizedList } from "@/hooks/useVirtualizedList";
import { useDebounce } from "@/hooks/useDebounce";
import ViewReminderDialog from "@/components/ViewReminderDialog";
import { insertReminderSchema, type Reminder, type InsertReminder } from "@shared/schema";

function toDatetimeLocalFormat(date: Date | string): string {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export default function RemindersModule() {
  const { toast } = useToast();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearchQuery = useDebounce(searchQuery, 300);
  const [selectedReminder, setSelectedReminder] = useState<Reminder | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [reminderToDelete, setReminderToDelete] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("active");
  const [dateFilter, setDateFilter] = useState<string>("all");

  const [viewDialogOpen, setViewDialogOpen] = useState(false);
  const [reminderToView, setReminderToView] = useState<Reminder | null>(null);

  const { data: reminders = [], isLoading, error } = useQuery<Reminder[]>({
    queryKey: ["/api/reminders"],
  });

  const form = useForm<InsertReminder>({
    resolver: zodResolver(insertReminderSchema.omit({ userId: true })),
    defaultValues: {
      title: "",
      description: "",
      triggerDate: toDatetimeLocalFormat(new Date()),
      repeat: "none",
      telegramEnabled: false,
      enabled: true,
    },
  });

  const createReminderMutation = useMutation({
    mutationFn: async (reminderData: Omit<InsertReminder, 'userId'>) => {
      return apiRequest("POST", "/api/reminders", reminderData);
    },
    onMutate: async (newReminder) => {
      await queryClient.cancelQueries({ queryKey: ["/api/reminders"] });
      const previousReminders = queryClient.getQueryData<Reminder[]>(["/api/reminders"]);
      
      const optimisticReminder: Reminder = {
        id: `temp-${Date.now()}`,
        userId: '',
        title: newReminder.title,
        description: newReminder.description || '',
        triggerDate: new Date(newReminder.triggerDate),
        repeat: newReminder.repeat || 'none',
        telegramEnabled: newReminder.telegramEnabled || false,
        enabled: newReminder.enabled ?? true,
        linkedNoteId: null,
        createdAt: new Date(),
      };
      
      queryClient.setQueryData<Reminder[]>(["/api/reminders"], (old) =>
        old ? [...old, optimisticReminder] : [optimisticReminder]
      );
      
      return { previousReminders };
    },
    onError: (err, newReminder, context) => {
      if (context?.previousReminders) {
        queryClient.setQueryData(["/api/reminders"], context.previousReminders);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось создать напоминание",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      form.reset();
      setIsDialogOpen(false);
      toast({
        title: "Напоминание создано",
        description: "Ваше напоминание успешно сохранено",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reminders"] });
    },
  });

  const updateReminderMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Omit<Partial<InsertReminder>, 'userId'> }) => {
      return apiRequest("PATCH", `/api/reminders/${id}`, data);
    },
    onMutate: async ({ id, data }) => {
      await queryClient.cancelQueries({ queryKey: ["/api/reminders"] });
      const previousReminders = queryClient.getQueryData<Reminder[]>(["/api/reminders"]);
      
      queryClient.setQueryData<Reminder[]>(["/api/reminders"], (old) =>
        old ? old.map((reminder) =>
          reminder.id === id
            ? { 
                ...reminder, 
                ...data, 
                triggerDate: data.triggerDate ? new Date(data.triggerDate) : reminder.triggerDate
              }
            : reminder
        ) : []
      );
      
      return { previousReminders };
    },
    onError: (err, variables, context) => {
      if (context?.previousReminders) {
        queryClient.setQueryData(["/api/reminders"], context.previousReminders);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось обновить напоминание",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      form.reset();
      setSelectedReminder(null);
      setIsDialogOpen(false);
      toast({
        title: "Напоминание обновлено",
        description: "Изменения успешно сохранены",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reminders"] });
    },
  });

  const deleteReminderMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest("DELETE", `/api/reminders/${id}`);
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["/api/reminders"] });
      const previousReminders = queryClient.getQueryData<Reminder[]>(["/api/reminders"]);
      
      queryClient.setQueryData<Reminder[]>(["/api/reminders"], (old) =>
        old ? old.filter((reminder) => reminder.id !== id) : []
      );
      
      return { previousReminders };
    },
    onError: (err, id, context) => {
      if (context?.previousReminders) {
        queryClient.setQueryData(["/api/reminders"], context.previousReminders);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось удалить напоминание",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      setSelectedReminder(null);
      toast({
        title: "Напоминание удалено",
        description: "Напоминание успешно удалено",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reminders"] });
    },
  });

  const toggleReminderMutation = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      return apiRequest("PATCH", `/api/reminders/${id}`, { enabled });
    },
    onMutate: async ({ id, enabled }) => {
      await queryClient.cancelQueries({ queryKey: ["/api/reminders"] });
      const previousReminders = queryClient.getQueryData<Reminder[]>(["/api/reminders"]);
      
      queryClient.setQueryData<Reminder[]>(["/api/reminders"], (old) =>
        old ? old.map((reminder) =>
          reminder.id === id ? { ...reminder, enabled } : reminder
        ) : []
      );
      
      return { previousReminders };
    },
    onError: (err, variables, context) => {
      if (context?.previousReminders) {
        queryClient.setQueryData(["/api/reminders"], context.previousReminders);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось изменить статус напоминания",
        variant: "destructive",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reminders"] });
    },
  });

  const filteredReminders = useMemo(() => {
    return reminders
      .filter((reminder) => {
        if (statusFilter === "active") return reminder.enabled;
        if (statusFilter === "completed") return !reminder.enabled;
        return true;
      })
      .filter(
        (reminder) =>
          reminder.title.toLowerCase().includes(debouncedSearchQuery.toLowerCase()) ||
          reminder.description.toLowerCase().includes(debouncedSearchQuery.toLowerCase())
      )
      .filter((reminder) => {
        if (dateFilter === "all") return true;
        const reminderDate = new Date(reminder.triggerDate);
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        
        switch (dateFilter) {
          case "today":
            const tomorrow = new Date(today);
            tomorrow.setDate(tomorrow.getDate() + 1);
            return reminderDate >= today && reminderDate < tomorrow;
          case "tomorrow":
            const dayAfterTomorrow = new Date(today);
            dayAfterTomorrow.setDate(dayAfterTomorrow.getDate() + 2);
            const tomorrowStart = new Date(today);
            tomorrowStart.setDate(tomorrowStart.getDate() + 1);
            return reminderDate >= tomorrowStart && reminderDate < dayAfterTomorrow;
          case "week":
            const weekFromNow = new Date(today);
            weekFromNow.setDate(weekFromNow.getDate() + 7);
            return reminderDate >= today && reminderDate < weekFromNow;
          case "past":
            return reminderDate < now;
          default:
            return true;
        }
      })
      .sort((a, b) => new Date(a.triggerDate).getTime() - new Date(b.triggerDate).getTime());
  }, [reminders, statusFilter, debouncedSearchQuery, dateFilter]);

  const { virtualItems, totalSize } = useVirtualizedList({
    items: filteredReminders,
    itemHeight: 240,
    containerRef: scrollRef,
    overscan: 8,
  });

  const handleSubmit = (data: Omit<InsertReminder, 'userId'>) => {
    const reminderData = {
      ...data,
      triggerDate: new Date(data.triggerDate).toISOString(),
    };
    
    if (selectedReminder) {
      updateReminderMutation.mutate({ id: selectedReminder.id, data: reminderData });
    } else {
      createReminderMutation.mutate(reminderData);
    }
  };

  const handleDeleteReminder = (id: string) => {
    setReminderToDelete(id);
    setDeleteDialogOpen(true);
  };

  const confirmDelete = () => {
    if (reminderToDelete) {
      deleteReminderMutation.mutate(reminderToDelete);
      setDeleteDialogOpen(false);
      setReminderToDelete(null);
    }
  };

  const handleEditReminder = (reminder: Reminder) => {
    setSelectedReminder(reminder);
    form.reset({
      title: reminder.title,
      description: reminder.description,
      triggerDate: toDatetimeLocalFormat(reminder.triggerDate),
      repeat: reminder.repeat as "none" | "daily" | "weekly" | "monthly",
      telegramEnabled: reminder.telegramEnabled,
      enabled: reminder.enabled,
    });
    setIsDialogOpen(true);
  };

  const getTimeUntilTrigger = (triggerDate: Date | string) => {
    const now = new Date();
    const trigger = new Date(triggerDate);
    const diff = trigger.getTime() - now.getTime();
    
    if (diff < 0) return "Просрочено";
    
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    
    if (days > 0) return `через ${days}д ${hours}ч`;
    if (hours > 0) return `через ${hours}ч ${minutes}м`;
    return `через ${minutes}м`;
  };

  const getRepeatLabel = (repeat: string) => {
    const labels: Record<string, string> = {
      none: "Без повтора",
      daily: "Ежедневно",
      weekly: "Еженедельно",
      monthly: "Ежемесячно",
    };
    return labels[repeat] || repeat;
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 sm:gap-3 px-2 sm:px-3 md:px-4 pt-2 sm:pt-3 md:pt-4 pb-3 sm:pb-4 md:pb-6 shrink-0 flex-wrap border-b">
        <div className="flex-1 w-full sm:w-auto sm:max-w-md order-1">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Поиск напоминаний..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
              data-testid="input-search-reminders"
            />
          </div>
        </div>
        
        <div className="flex items-center gap-2 w-full sm:w-auto order-3 sm:order-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="flex-1 sm:w-[140px] md:w-[180px]" data-testid="select-status-filter">
              <Filter className="w-4 h-4 mr-2" />
              <SelectValue placeholder="Статус" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все</SelectItem>
              <SelectItem value="active">Активные</SelectItem>
              <SelectItem value="completed">Завершенные</SelectItem>
            </SelectContent>
          </Select>
          
          <Select value={dateFilter} onValueChange={setDateFilter}>
            <SelectTrigger className="flex-1 sm:w-[140px] md:w-[180px]" data-testid="select-date-filter">
              <Calendar className="w-4 h-4 mr-2" />
              <SelectValue placeholder="Дата" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все даты</SelectItem>
              <SelectItem value="today">Сегодня</SelectItem>
              <SelectItem value="tomorrow">Завтра</SelectItem>
              <SelectItem value="week">На неделю</SelectItem>
              <SelectItem value="past">Просроченные</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button
              onClick={() => {
                setSelectedReminder(null);
                form.reset({
                  title: "",
                  description: "",
                  triggerDate: toDatetimeLocalFormat(new Date()),
                  repeat: "none",
                  telegramEnabled: false,
                  enabled: true,
                });
              }}
              data-testid="button-add-reminder"
              className="w-full sm:w-auto order-2 sm:order-3"
            >
              <Plus className="w-4 h-4 mr-2" />
              <span className="hidden sm:inline">Новое напоминание</span>
              <span className="sm:hidden">Новое</span>
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {selectedReminder ? "Редактировать напоминание" : "Новое напоминание"}
              </DialogTitle>
              <DialogDescription>
                {selectedReminder
                  ? "Внесите изменения в напоминание"
                  : "Создайте новое напоминание"}
              </DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4 mt-4">
                <FormField
                  control={form.control}
                  name="title"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Заголовок</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Заголовок напоминания"
                          {...field}
                          data-testid="input-reminder-title"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Описание</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder="Описание напоминания..."
                          {...field}
                          rows={4}
                          data-testid="input-reminder-description"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                
                <FormField
                  control={form.control}
                  name="triggerDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Дата и время</FormLabel>
                      <FormControl>
                        <Input
                          type="datetime-local"
                          value={typeof field.value === 'string' ? field.value : toDatetimeLocalFormat(field.value)}
                          onChange={(e) => field.onChange(e.target.value)}
                          data-testid="input-reminder-trigger-date"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                
                <FormField
                  control={form.control}
                  name="repeat"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Повтор</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger data-testid="select-reminder-repeat">
                            <SelectValue placeholder="Выберите повтор" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="none">Без повтора</SelectItem>
                          <SelectItem value="daily">Ежедневно</SelectItem>
                          <SelectItem value="weekly">Еженедельно</SelectItem>
                          <SelectItem value="monthly">Ежемесячно</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                
                <FormField
                  control={form.control}
                  name="telegramEnabled"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between rounded-lg border p-4">
                      <div className="space-y-0.5">
                        <FormLabel className="text-base">Уведомления в Telegram</FormLabel>
                        <FormDescription className="text-sm text-muted-foreground">
                          Получать напоминания в Telegram
                        </FormDescription>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          data-testid="switch-reminder-telegram"
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
                
                <Button
                  type="submit"
                  className="w-full"
                  data-testid="button-save-reminder"
                  disabled={createReminderMutation.isPending || updateReminderMutation.isPending}
                >
                  {createReminderMutation.isPending || updateReminderMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Сохранение...
                    </>
                  ) : (
                    selectedReminder ? "Сохранить" : "Создать"
                  )}
                </Button>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
      </div>

      {error ? (
        <Card className="flex-1 flex items-center justify-center m-2 sm:m-3 md:m-4">
          <CardContent className="text-center py-12">
            <CardTitle className="mb-2 text-destructive">Ошибка загрузки</CardTitle>
            <CardDescription>Не удалось загрузить напоминания</CardDescription>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <ScrollArea className="flex-1">
          <div className="space-y-4 p-2 sm:p-3 md:p-4">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        </ScrollArea>
      ) : filteredReminders.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-2 sm:p-3 md:p-4">
          <EmptyState
            icon={Bell}
            title="Нет напоминаний"
            description={
              searchQuery
                ? "По вашему запросу ничего не найдено"
                : "Создайте напоминание чтобы не забыть важное"
            }
            actionLabel={!searchQuery ? "Создать напоминание" : undefined}
            onAction={!searchQuery ? () => {
              setSelectedReminder(null);
              form.reset({
                title: "",
                description: "",
                triggerDate: toDatetimeLocalFormat(new Date()),
                repeat: "none",
                telegramEnabled: false,
                enabled: true,
              });
              setIsDialogOpen(true);
            } : undefined}
          />
        </div>
      ) : (
        <ScrollArea className="flex-1 min-h-0" ref={scrollRef}>
          <div className="p-2 sm:p-3 md:p-4" style={{ height: `${totalSize}px`, position: 'relative' }}>
            {virtualItems.map((virtualItem) => {
              const reminder = filteredReminders[virtualItem.index];
              return (
                <div
                  key={reminder.id}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    height: `${virtualItem.size}px`,
                    transform: `translateY(${virtualItem.start}px)`,
                    paddingLeft: 'inherit',
                    paddingRight: 'inherit',
                  }}
                >
                  <Card
                    onClick={() => {
                      setReminderToView(reminder);
                      setViewDialogOpen(true);
                    }}
                    className="hover-elevate cursor-pointer min-h-[180px]"
                    data-testid={`card-reminder-${reminder.id}`}
                  >
                    <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-3 pb-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          {reminder.enabled ? (
                            <Bell className="w-4 h-4 text-primary flex-shrink-0" data-testid={`icon-enabled-${reminder.id}`} />
                          ) : (
                            <BellOff className="w-4 h-4 text-muted-foreground flex-shrink-0" data-testid={`icon-disabled-${reminder.id}`} />
                          )}
                          <CardTitle className="text-base truncate">{sanitizeText(reminder.title)}</CardTitle>
                        </div>
                        <CardDescription className="text-sm line-clamp-1 ml-6">
                          {new Date(reminder.triggerDate).toLocaleString("ru-RU", { 
                            day: '2-digit', 
                            month: '2-digit', 
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </CardDescription>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={(e) => { e.stopPropagation(); handleEditReminder(reminder); }}
                          data-testid={`button-edit-reminder-${reminder.id}`}
                          aria-label="Редактировать напоминание"
                        >
                          <Edit className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={(e) => { e.stopPropagation(); handleDeleteReminder(reminder.id); }}
                          data-testid={`button-delete-reminder-${reminder.id}`}
                          aria-label="Удалить напоминание"
                        >
                          <Trash2 className="w-4 h-4 text-destructive" />
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2 p-3 pt-0">
                      {reminder.description && (
                        <p className="text-sm text-muted-foreground line-clamp-2 break-words">
                          {sanitizeText(reminder.description)}
                        </p>
                      )}
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant="outline" data-testid={`badge-time-${reminder.id}`} className="shrink-0">
                          {getTimeUntilTrigger(reminder.triggerDate)}
                        </Badge>
                        {reminder.repeat !== "none" && (
                          <Badge variant="secondary" data-testid={`badge-repeat-${reminder.id}`} className="shrink-0">
                            {getRepeatLabel(reminder.repeat)}
                          </Badge>
                        )}
                        {reminder.telegramEnabled && (
                          <Badge variant="secondary" data-testid={`badge-telegram-${reminder.id}`} className="shrink-0">
                            Telegram
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-3 pt-2 border-t" onClick={(e) => e.stopPropagation()}>
                        <Label htmlFor={`toggle-${reminder.id}`} className="text-sm shrink-0">
                          {reminder.enabled ? "Активно" : "Выключено"}
                        </Label>
                        <Switch
                          id={`toggle-${reminder.id}`}
                          checked={reminder.enabled}
                          onCheckedChange={(checked) =>
                            toggleReminderMutation.mutate({ id: reminder.id, enabled: checked })
                          }
                          data-testid={`switch-toggle-reminder-${reminder.id}`}
                          className="shrink-0"
                        />
                      </div>
                    </CardContent>
                  </Card>
                </div>
              );
            })}
          </div>
        </ScrollArea>
      )}

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Вы уверены?</AlertDialogTitle>
            <AlertDialogDescription>
              Это действие нельзя отменить. Напоминание будет удалено навсегда.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-reminder">
              Отмена
            </AlertDialogCancel>
            <AlertDialogAction 
              onClick={confirmDelete} 
              data-testid="button-confirm-delete-reminder"
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ViewReminderDialog 
        reminder={reminderToView} 
        open={viewDialogOpen} 
        onOpenChange={setViewDialogOpen}
      />
    </div>
  );
}
