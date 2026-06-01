import { useState, useMemo, useCallback, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Responsive, WidthProvider, Layout } from "react-grid-layout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SkeletonCard, SkeletonServerCard } from "@/components/ui/skeleton";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Edit3, Plus, X, Settings2 } from "lucide-react";
import type { DashboardWidget } from "@shared/schema";
import ServerCardWidget from "./widgets/ServerCardWidget";
import ServersByTagWidget from "./widgets/ServersByTagWidget";
import NotesListWidget from "./widgets/NotesListWidget";
import ServerStatsWidget from "./widgets/ServerStatsWidget";
import DockerWidget from "./widgets/DockerWidget";
import RemindersWidget from "./widgets/RemindersWidget";
import NoteSingleWidget from "./widgets/NoteSingleWidget";
import ChartWidget from "./widgets/ChartWidget";
import QuickActionsWidget from "./widgets/QuickActionsWidget";
import MetricsTableWidget from "./widgets/MetricsTableWidget";
import AddWidgetDialog from "./AddWidgetDialog";
import WidgetSettingsDialog from "./WidgetSettingsDialog";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";

const ResponsiveGridLayout = WidthProvider(Responsive);

const BREAKPOINTS = { lg: 1200, md: 768, sm: 480, xs: 0 };
const COLS = { lg: 12, md: 6, sm: 4, xs: 2 };

export default function DashboardModule() {
  const { toast } = useToast();
  const [isEditMode, setIsEditMode] = useState(false);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [settingsWidget, setSettingsWidget] = useState<DashboardWidget | null>(null);
  const [isMobile, setIsMobile] = useState(false);

  const { data: widgets = [], isLoading } = useQuery<DashboardWidget[]>({
    queryKey: ["/api/dashboard/widgets"],
  });

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const deleteWidgetMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest("DELETE", `/api/dashboard/widgets/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widgets"] });
      toast({
        title: "Виджет удален",
        description: "Виджет успешно удален с dashboard",
      });
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось удалить виджет",
        variant: "destructive",
      });
    },
  });

  const updateLayoutMutation = useMutation({
    mutationFn: async (layouts: { id: string; position: string; size: string }[]) => {
      return Promise.all(
        layouts.map(({ id, position, size }) =>
          apiRequest("PATCH", `/api/dashboard/widgets/${id}`, { position, size })
        )
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/widgets"] });
    },
  });

  const layouts = useMemo(() => {
    const gridLayouts: Layout[] = widgets.map((widget) => {
      const position = JSON.parse(widget.position || "{}");
      const size = JSON.parse(widget.size || "{}");
      return {
        i: widget.id,
        x: position.x || 0,
        y: position.y || 0,
        w: size.w || 4,
        h: size.h || 3,
        minW: 2,
        minH: 2,
      };
    });
    return { lg: gridLayouts, md: gridLayouts, sm: gridLayouts, xs: gridLayouts };
  }, [widgets]);

  const handleLayoutChange = useCallback((layout: Layout[], allLayouts: any) => {
    // Only persist layout on drag/resize end, not during
  }, []);

  const persistLayoutChanges = useCallback((layout: Layout[]) => {
    const updates = layout.map((item) => {
      const widget = widgets.find((w) => w.id === item.i);
      if (!widget) return null;

      const newPosition = JSON.stringify({ x: item.x, y: item.y });
      const newSize = JSON.stringify({ w: item.w, h: item.h });

      const currentPosition = widget.position || "{}";
      const currentSize = widget.size || "{}";
      if (newPosition === currentPosition && newSize === currentSize) return null;

      return { id: widget.id, position: newPosition, size: newSize };
    }).filter(Boolean) as { id: string; position: string; size: string }[];

    if (updates.length > 0) {
      updateLayoutMutation.mutate(updates);
    }
  }, [widgets, updateLayoutMutation]);

  const handleDragStop = useCallback((layout: Layout[]) => {
    if (!isEditMode) return;
    persistLayoutChanges(layout);
  }, [isEditMode, persistLayoutChanges]);

  const handleResizeStop = useCallback((layout: Layout[]) => {
    if (!isEditMode) return;
    persistLayoutChanges(layout);
  }, [isEditMode, persistLayoutChanges]);

  const handleDeleteWidget = useCallback((widgetId: string) => {
    deleteWidgetMutation.mutate(widgetId);
  }, [deleteWidgetMutation]);

  const renderWidget = (widget: DashboardWidget) => {
    const config = JSON.parse(widget.config || "{}");
    const colorTheme = widget.colorTheme || "default";
    const visibleMetrics = widget.visibleMetrics || [];
    
    let widgetContent;
    switch (widget.type) {
      case "server_card":
        widgetContent = <ServerCardWidget serverId={config.serverId} colorTheme={colorTheme} visibleMetrics={visibleMetrics} />;
        break;
      case "servers_by_tag":
        widgetContent = <ServersByTagWidget tag={config.tag} colorTheme={colorTheme} />;
        break;
      case "server_stats":
        widgetContent = <ServerStatsWidget />;
        break;
      case "notes_list":
        widgetContent = <NotesListWidget limit={config.limit} />;
        break;
      case "note_single":
        widgetContent = <NoteSingleWidget noteId={config.noteId} />;
        break;
      case "docker":
        widgetContent = <DockerWidget serverId={config.serverId} />;
        break;
      case "reminders":
        widgetContent = <RemindersWidget limit={config.limit} />;
        break;
      case "chart":
        widgetContent = <ChartWidget serverId={config.serverId} colorTheme={colorTheme} visibleMetrics={visibleMetrics} />;
        break;
      case "quick_actions":
        widgetContent = <QuickActionsWidget />;
        break;
      case "metrics_table":
        widgetContent = <MetricsTableWidget serverId={config.serverId} colorTheme={colorTheme} limit={config.limit || 10} />;
        break;
      default:
        widgetContent = (
          <Card className="h-full p-4">
            <div className="text-sm text-muted-foreground">
              Неизвестный тип виджета: {widget.type}
            </div>
          </Card>
        );
    }

    return (
      <div 
        key={widget.id} 
        className="relative"
      >
        <div className={`absolute top-2 right-2 z-10 flex gap-1 ${!isEditMode ? 'hidden' : ''}`}>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 bg-card/95 backdrop-blur-sm border border-border shadow-sm hover-elevate active-elevate-2"
            onClick={() => setSettingsWidget(widget)}
            data-testid={`button-settings-widget-${widget.id}`}
            aria-label="Настройки виджета"
          >
            <Settings2 className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 bg-card/95 backdrop-blur-sm border border-border shadow-sm hover-elevate active-elevate-2"
            onClick={() => handleDeleteWidget(widget.id)}
            data-testid={`button-delete-widget-${widget.id}`}
            aria-label="Удалить виджет"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        {widgetContent}
      </div>
    );
  };

  if (isLoading) {
    return (
      <div className="p-2 sm:p-3 md:p-4 h-full overflow-auto">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
          <SkeletonServerCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonServerCard />
          <SkeletonCard />
          <SkeletonServerCard />
        </div>
      </div>
    );
  }

  return (
    <>
      <AddWidgetDialog open={showAddDialog} onOpenChange={setShowAddDialog} />
      <WidgetSettingsDialog
        widget={settingsWidget || { id: '', userId: '', type: 'server_card', config: '{}', position: '{}', size: '{}', order: 0, colorTheme: null, visibleMetrics: null, refreshInterval: null, createdAt: new Date() }}
        open={!!settingsWidget}
        onOpenChange={(open) => !open && setSettingsWidget(null)}
      />
      <div className="h-full flex flex-col overflow-hidden">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-2 sm:p-3 md:p-4 border-b gap-2 sm:gap-3 shrink-0">
        <h1 className="text-lg sm:text-xl md:text-2xl font-bold">Dashboard</h1>
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant={isEditMode ? "default" : "outline"}
            onClick={() => setIsEditMode(!isEditMode)}
            data-testid="button-toggle-edit-mode"
            size="sm"
          >
            <Edit3 className="h-3 w-3 sm:h-4 sm:w-4 mr-1 sm:mr-2" />
            <span className="hidden sm:inline">{isEditMode ? "Готово" : "Редактировать"}</span>
            <span className="sm:hidden text-xs">{isEditMode ? "Готово" : "Ред."}</span>
          </Button>
          {isEditMode && (
            <Button
              variant="outline"
              onClick={() => setShowAddDialog(true)}
              data-testid="button-add-widget"
              size="sm"
            >
              <Plus className="h-3 w-3 sm:h-4 sm:w-4 mr-1 sm:mr-2" />
              <span className="hidden sm:inline">Добавить виджет</span>
              <span className="sm:hidden text-xs">Добав.</span>
            </Button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto p-2 sm:p-3 md:p-4 min-h-0">
        {widgets.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-4">
            <p className="text-muted-foreground mb-4">
              У вас пока нет виджетов на dashboard
            </p>
            <Button onClick={() => setIsEditMode(true)} data-testid="button-start-editing">
              <Plus className="h-4 w-4 mr-2" />
              Добавить первый виджет
            </Button>
          </div>
        ) : (
          <div className="relative">
            {isEditMode && (
              <div 
                className="absolute inset-0 pointer-events-none z-0"
                style={{
                  backgroundImage: `
                    linear-gradient(to right, hsl(var(--border)) 1px, transparent 1px),
                    linear-gradient(to bottom, hsl(var(--border)) 1px, transparent 1px)
                  `,
                  backgroundSize: 'calc(100% / 12) 116px',
                  opacity: 0.3
                }}
                data-testid="grid-overlay"
              />
            )}
            <ResponsiveGridLayout
              className="layout relative z-10"
              layouts={layouts}
              breakpoints={BREAKPOINTS}
              cols={COLS}
              rowHeight={100}
              margin={[16, 16]}
              containerPadding={[0, 0]}
              isDraggable={isEditMode}
              isResizable={isEditMode && !isMobile}
              onLayoutChange={handleLayoutChange}
              onDragStop={handleDragStop}
              onResizeStop={handleResizeStop}
              draggableHandle=".drag-handle"
              compactType="vertical"
              preventCollision={false}
            >
              {widgets.map(renderWidget)}
            </ResponsiveGridLayout>
          </div>
        )}
      </div>
      </div>
    </>
  );
}
