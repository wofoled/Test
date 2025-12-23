import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Loader2 } from "lucide-react";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { sanitizeText } from "@/lib/sanitize";
import type { Server, DashboardWidget, Note, ServerTag } from "@shared/schema";

interface AddWidgetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const WIDGET_TYPES = [
  { value: "server_card", label: "Карточка сервера", description: "Показывает статус и метрики одного сервера" },
  { value: "servers_by_tag", label: "Сервера по тегу", description: "Таблица серверов с выбранным тегом" },
  { value: "server_stats", label: "Статистика серверов", description: "Общая статистика всех серверов" },
  { value: "notes_list", label: "Список заметок", description: "Последние или важные заметки" },
  { value: "note_single", label: "Одна заметка", description: "Отображение одной заметки с редактированием" },
  { value: "docker", label: "Docker контейнеры", description: "Статистика Docker контейнеров сервера" },
  { value: "reminders", label: "Напоминания", description: "Ближайшие активные напоминания" },
  { value: "chart", label: "График метрик", description: "График метрик сервера" },
  { value: "quick_actions", label: "Быстрые действия", description: "Быстрое создание заметок, напоминаний, серверов" },
  { value: "metrics_table", label: "Таблица метрик", description: "Табличное отображение метрик сервера с сортировкой" },
];

const DEFAULT_SIZES = {
  server_card: { w: 4, h: 3 },
  servers_by_tag: { w: 6, h: 4 },
  server_stats: { w: 4, h: 2 },
  notes_list: { w: 4, h: 4 },
  note_single: { w: 4, h: 4 },
  docker: { w: 6, h: 3 },
  reminders: { w: 4, h: 3 },
  chart: { w: 6, h: 3 },
  quick_actions: { w: 4, h: 3 },
  metrics_table: { w: 6, h: 4 },
};

export default function AddWidgetDialog({ open, onOpenChange }: AddWidgetDialogProps) {
  const { toast } = useToast();
  const [widgetType, setWidgetType] = useState<string>("");
  const [serverId, setServerId] = useState<string>("");
  const [noteId, setNoteId] = useState<string>("");
  const [limit, setLimit] = useState<string>("10");
  const [tag, setTag] = useState<string>("");

  const { data: servers = [] } = useQuery<Server[]>({
    queryKey: ["/api/servers"],
    enabled: open,
  });

  const { data: notes = [] } = useQuery<Note[]>({
    queryKey: ["/api/notes"],
    enabled: open,
  });

  const { data: widgets = [] } = useQuery<DashboardWidget[]>({
    queryKey: ["/api/dashboard/widgets"],
    enabled: open,
  });

  const { data: serverTags = [] } = useQuery<ServerTag[]>({
    queryKey: ["/api/server-tags"],
    enabled: open,
  });

  const uniqueTags = Array.from(new Set(serverTags.map(st => st.tag)));

  const createWidgetMutation = useMutation({
    mutationFn: async (data: any) => {
      return apiRequest("POST", "/api/dashboard/widgets", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widgets"] });
      toast({
        title: "Виджет добавлен",
        description: "Виджет успешно добавлен на dashboard",
      });
      handleClose();
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось добавить виджет",
        variant: "destructive",
      });
    },
  });

  const handleClose = () => {
    setWidgetType("");
    setServerId("");
    setNoteId("");
    setLimit("10");
    setTag("");
    onOpenChange(false);
  };

  const handleCreate = () => {
    if (!widgetType) {
      toast({
        title: "Выберите тип виджета",
        variant: "destructive",
      });
      return;
    }

    if ((widgetType === "server_card" || widgetType === "docker" || widgetType === "chart" || widgetType === "metrics_table") && !serverId) {
      toast({
        title: "Выберите сервер",
        variant: "destructive",
      });
      return;
    }

    if (widgetType === "note_single" && !noteId) {
      toast({
        title: "Выберите заметку",
        variant: "destructive",
      });
      return;
    }

    if (widgetType === "servers_by_tag" && !tag) {
      toast({
        title: "Выберите тег",
        variant: "destructive",
      });
      return;
    }

    const config: any = {};
    if (widgetType === "server_card" || widgetType === "docker" || widgetType === "chart" || widgetType === "metrics_table") {
      config.serverId = serverId;
    }
    if (widgetType === "note_single") {
      config.noteId = noteId;
    }
    if (widgetType === "servers_by_tag") {
      config.tag = tag;
    }
    if (widgetType === "notes_list" || widgetType === "reminders" || widgetType === "metrics_table") {
      const parsedLimit = parseInt(limit);
      config.limit = isNaN(parsedLimit) || parsedLimit < 1 ? (widgetType === "metrics_table" ? 10 : 5) : parsedLimit;
    }

    const maxY = widgets.reduce((max: number, w: any) => {
      const pos = JSON.parse(w.position || "{}");
      const size = JSON.parse(w.size || "{}");
      return Math.max(max, (pos.y || 0) + (size.h || 2));
    }, 0);

    const defaultSize = DEFAULT_SIZES[widgetType as keyof typeof DEFAULT_SIZES] || { w: 4, h: 2 };

    createWidgetMutation.mutate({
      userId: "admin",
      type: widgetType,
      config: JSON.stringify(config),
      position: JSON.stringify({ x: 0, y: maxY }),
      size: JSON.stringify(defaultSize),
      order: widgets.length,
    });
  };

  const selectedType = WIDGET_TYPES.find(t => t.value === widgetType);
  const needsServer = widgetType === "server_card" || widgetType === "docker" || widgetType === "chart" || widgetType === "metrics_table";
  const needsNote = widgetType === "note_single";
  const needsTag = widgetType === "servers_by_tag";
  const needsLimit = widgetType === "notes_list" || widgetType === "reminders" || widgetType === "metrics_table";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="dialog-add-widget">
        <DialogHeader>
          <DialogTitle>Добавить виджет</DialogTitle>
          <DialogDescription>
            Выберите тип виджета и настройте его параметры
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 mt-4">
          <div className="space-y-2">
            <Label htmlFor="widget-type">Тип виджета</Label>
            <Select value={widgetType} onValueChange={setWidgetType}>
              <SelectTrigger id="widget-type" data-testid="select-widget-type">
                <SelectValue placeholder="Выберите тип виджета" />
              </SelectTrigger>
              <SelectContent>
                {WIDGET_TYPES.map((type) => (
                  <SelectItem key={type.value} value={type.value} data-testid={`option-widget-${type.value}`}>
                    {type.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedType && (
              <p className="text-sm text-muted-foreground">{selectedType.description}</p>
            )}
          </div>

          <div className={`space-y-2 ${!needsServer ? 'hidden' : ''}`}>
            <Label htmlFor="server-select">Сервер</Label>
            <Select value={serverId} onValueChange={setServerId}>
              <SelectTrigger id="server-select" data-testid="select-server">
                <SelectValue placeholder="Выберите сервер" />
              </SelectTrigger>
              <SelectContent>
                {servers.map((server) => (
                  <SelectItem key={server.id} value={server.id} data-testid={`option-server-${server.id}`}>
                    {sanitizeText(server.name)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className={`space-y-2 ${!needsNote ? 'hidden' : ''}`}>
            <Label htmlFor="note-select">Заметка</Label>
            <Select value={noteId} onValueChange={setNoteId}>
              <SelectTrigger id="note-select" data-testid="select-note">
                <SelectValue placeholder="Выберите заметку" />
              </SelectTrigger>
              <SelectContent>
                {notes.map((note) => (
                  <SelectItem key={note.id} value={note.id} data-testid={`option-note-${note.id}`}>
                    {sanitizeText(note.title)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className={`space-y-2 ${!needsTag ? 'hidden' : ''}`}>
            <Label htmlFor="tag-select">Тег</Label>
            <Select value={tag} onValueChange={setTag}>
              <SelectTrigger id="tag-select" data-testid="select-tag">
                <SelectValue placeholder="Выберите тег" />
              </SelectTrigger>
              <SelectContent>
                {uniqueTags.map((tagName) => (
                  <SelectItem key={tagName} value={tagName} data-testid={`option-tag-${tagName}`}>
                    {sanitizeText(tagName)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className={`space-y-2 ${!needsLimit ? 'hidden' : ''}`}>
            <Label htmlFor="limit-input">Количество заметок</Label>
            <Input
              id="limit-input"
              type="number"
              min="1"
              max="20"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              data-testid="input-widget-limit"
            />
          </div>

          <div className="flex justify-end gap-2 mt-6">
            <Button
              variant="outline"
              onClick={handleClose}
              data-testid="button-cancel-widget"
            >
              Отмена
            </Button>
            <Button
              onClick={handleCreate}
              disabled={createWidgetMutation.isPending}
              data-testid="button-create-widget"
            >
              {createWidgetMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Создание...
                </>
              ) : (
                'Создать'
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
