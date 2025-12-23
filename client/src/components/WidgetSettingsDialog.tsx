import { useState, useEffect } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { DashboardWidget } from "@shared/schema";
import { Palette, BarChart3, Settings2 } from "lucide-react";

interface WidgetSettingsDialogProps {
  widget: DashboardWidget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const COLOR_THEMES = [
  { value: "default", label: "По умолчанию", color: "hsl(var(--primary))" },
  { value: "blue", label: "Синий", color: "hsl(217, 91%, 60%)" },
  { value: "green", label: "Зеленый", color: "hsl(142, 71%, 45%)" },
  { value: "red", label: "Красный", color: "hsl(0, 72%, 51%)" },
  { value: "purple", label: "Фиолетовый", color: "hsl(262, 83%, 58%)" },
  { value: "orange", label: "Оранжевый", color: "hsl(25, 95%, 53%)" },
];

const SERVER_CARD_METRICS = [
  { id: "cpu", label: "CPU" },
  { id: "ram", label: "RAM" },
  { id: "disk", label: "Disk" },
  { id: "temp", label: "CPU Temp" },
  { id: "io", label: "Disk I/O" },
  { id: "network", label: "Network" },
  { id: "uptime", label: "Uptime" },
  { id: "processes", label: "Processes" },
  { id: "docker", label: "Docker" },
  { id: "ip", label: "IP Addresses" },
  { id: "os", label: "OS Info" },
  { id: "lastSeen", label: "Last Seen" },
];

const CHART_METRICS = [
  { id: "cpu", label: "CPU %" },
  { id: "ram", label: "RAM %" },
  { id: "disk", label: "Disk %" },
  { id: "network_rx", label: "Network RX" },
  { id: "network_tx", label: "Network TX" },
  { id: "disk_io_read", label: "Disk Read" },
  { id: "disk_io_write", label: "Disk Write" },
  { id: "cpu_temp", label: "CPU Temp" },
];

export default function WidgetSettingsDialog({
  widget,
  open,
  onOpenChange,
}: WidgetSettingsDialogProps) {
  const { toast } = useToast();
  const [colorTheme, setColorTheme] = useState<string | null>(
    widget.colorTheme || "default"
  );
  const [visibleMetrics, setVisibleMetrics] = useState<string[]>(
    widget.visibleMetrics || []
  );
  const [refreshInterval, setRefreshInterval] = useState<number>(
    widget.refreshInterval || 60
  );

  useEffect(() => {
    if (open && widget) {
      setColorTheme(widget.colorTheme || "default");
      setVisibleMetrics(widget.visibleMetrics || []);
      setRefreshInterval(widget.refreshInterval || 60);
    }
  }, [widget, open]);

  const updateWidgetMutation = useMutation({
    mutationFn: async (data: {
      colorTheme?: string | null;
      visibleMetrics?: string[] | null;
      refreshInterval?: number | null;
    }) => {
      return apiRequest("PATCH", `/api/dashboard/widgets/${widget.id}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widgets"] });
      toast({
        title: "Настройки сохранены",
        description: "Настройки виджета успешно обновлены",
      });
      onOpenChange(false);
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось сохранить настройки",
        variant: "destructive",
      });
    },
  });

  const handleSave = () => {
    if (!widget.id) return;
    updateWidgetMutation.mutate({
      colorTheme: colorTheme === "default" ? null : colorTheme,
      visibleMetrics: visibleMetrics.length > 0 ? visibleMetrics : null,
      refreshInterval: refreshInterval !== 60 ? refreshInterval : null,
    });
  };

  const toggleMetric = (metricId: string) => {
    setVisibleMetrics((prev) =>
      prev.includes(metricId)
        ? prev.filter((m) => m !== metricId)
        : [...prev, metricId]
    );
  };

  const showMetricsTab =
    widget.type === "server_card" || widget.type === "chart" || widget.type === "servers_by_tag";

  const availableMetrics =
    widget.type === "server_card" ? SERVER_CARD_METRICS : CHART_METRICS;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl" data-testid="dialog-widget-settings">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings2 className="h-5 w-5" />
            Настройки виджета
          </DialogTitle>
        </DialogHeader>

        <Tabs defaultValue="colors" className="w-full">
          <TabsList className={`grid w-full ${showMetricsTab ? 'grid-cols-3' : 'grid-cols-2'}`}>
            <TabsTrigger value="colors" data-testid="tab-colors">
              <Palette className="h-4 w-4 mr-2" />
              Цвета
            </TabsTrigger>
            <TabsTrigger 
              value="metrics" 
              data-testid="tab-metrics"
              disabled={!showMetricsTab}
              className={!showMetricsTab ? 'hidden' : ''}
            >
              <BarChart3 className="h-4 w-4 mr-2" />
              Метрики
            </TabsTrigger>
            <TabsTrigger value="general" data-testid="tab-general">
              <Settings2 className="h-4 w-4 mr-2" />
              Общее
            </TabsTrigger>
          </TabsList>

          <TabsContent value="colors" className="space-y-4">
            <div className="space-y-2">
              <Label>Цветовая тема</Label>
              <p className="text-sm text-muted-foreground">
                Выберите цветовую схему для виджета
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {COLOR_THEMES.map((theme) => (
                <Card
                  key={theme.value}
                  className={`p-4 cursor-pointer hover-elevate active-elevate-2 ${
                    colorTheme === theme.value ? "ring-2 ring-primary" : ""
                  }`}
                  onClick={() => setColorTheme(theme.value)}
                  data-testid={`color-theme-${theme.value}`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-8 h-8 rounded-md"
                      style={{ backgroundColor: theme.color }}
                    />
                    <div className="flex-1">
                      <p className="font-medium text-sm">{theme.label}</p>
                      {colorTheme === theme.value && (
                        <Badge variant="default" className="mt-1">
                          Выбрано
                        </Badge>
                      )}
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="metrics" className={`space-y-4 ${!showMetricsTab ? 'hidden' : ''}`}>
            <div className="space-y-2">
              <Label>Видимые метрики</Label>
              <p className="text-sm text-muted-foreground">
                Выберите метрики для отображения в виджете. Если ничего не
                выбрано, будут показаны все метрики.
              </p>
            </div>
            <div className="space-y-3">
              {availableMetrics.map((metric) => (
                <div
                  key={metric.id}
                  className="flex items-center space-x-2"
                  data-testid={`metric-option-${metric.id}`}
                >
                  <Checkbox
                    id={`metric-${metric.id}`}
                    checked={
                      visibleMetrics.length === 0 ||
                      visibleMetrics.includes(metric.id)
                    }
                    onCheckedChange={() => toggleMetric(metric.id)}
                    data-testid={`checkbox-metric-${metric.id}`}
                  />
                  <Label
                    htmlFor={`metric-${metric.id}`}
                    className="text-sm cursor-pointer"
                  >
                    {metric.label}
                  </Label>
                </div>
              ))}
            </div>
            {visibleMetrics.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setVisibleMetrics([])}
                data-testid="button-reset-metrics"
              >
                Сбросить (показать все)
              </Button>
            )}
          </TabsContent>

          <TabsContent value="general" className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="refresh-interval">
                Интервал обновления (секунды)
              </Label>
              <p className="text-sm text-muted-foreground">
                Как часто виджет должен обновлять данные (минимум 5 секунд)
              </p>
              <Input
                id="refresh-interval"
                type="number"
                min={5}
                max={300}
                value={refreshInterval}
                onChange={(e) =>
                  setRefreshInterval(Math.max(5, parseInt(e.target.value) || 60))
                }
                data-testid="input-refresh-interval"
              />
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            data-testid="button-cancel"
          >
            Отмена
          </Button>
          <Button
            onClick={handleSave}
            disabled={updateWidgetMutation.isPending}
            data-testid="button-save"
          >
            {updateWidgetMutation.isPending ? "Сохранение..." : "Сохранить"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
