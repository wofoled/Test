import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Container, Box } from "lucide-react";
import { sanitizeText } from "@/lib/sanitize";
import { memo } from "react";
import type { Server as ServerType, Metric } from "@shared/schema";
import { useCountUp } from "@/hooks/useCountUp";

interface DockerWidgetProps {
  serverId?: string;
}

const DockerWidget = memo(function DockerWidget({ serverId }: DockerWidgetProps) {
  const { data: servers = [] } = useQuery<ServerType[]>({
    queryKey: ["/api/servers"],
  });

  const server = serverId ? servers.find(s => s.id === serverId) : servers[0];

  const { data: metrics = [] } = useQuery<Metric[]>({
    queryKey: [`/api/metrics/${server?.id}`],
    enabled: !!server,
  });

  const latestMetric = metrics[0];

  const animatedRunning = useCountUp({ end: latestMetric?.dockerContainersRunning || 0, duration: 800 });
  const animatedStopped = useCountUp({ end: latestMetric?.dockerContainersStopped || 0, duration: 800 });
  const animatedTotal = useCountUp({ end: latestMetric?.dockerContainersTotal || 0, duration: 800 });
  const animatedCpu = useCountUp({ end: latestMetric?.dockerCpuUsageTotal || 0, duration: 800 });

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  };

  if (!server || !latestMetric) {
    return (
      <Card className="h-full flex flex-col" data-testid="widget-docker-empty">
        <CardContent className="flex items-center justify-center flex-1">
          <p className="text-sm text-muted-foreground">Нет данных</p>
        </CardContent>
      </Card>
    );
  }

  if (latestMetric.dockerContainersTotal === 0) {
    return (
      <Card className="h-full flex flex-col" data-testid="widget-docker-no-containers">
        <CardHeader className="pb-2 shrink-0">
          <CardTitle className="text-sm sm:text-base flex items-center gap-2">
            <Container className="h-4 w-4 shrink-0" />
            <span className="truncate">Docker - {sanitizeText(server.name)}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex-1 flex flex-col items-center justify-center">
          <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center mb-2">
            <Box className="w-5 h-5 text-muted-foreground" />
          </div>
          <p className="text-sm font-medium mb-1">Нет контейнеров</p>
          <p className="text-xs text-muted-foreground text-center">
            Docker не обнаружен
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="h-full flex flex-col" data-testid={`widget-docker-${server.id}`}>
      <CardHeader className="pb-2 shrink-0">
        <CardTitle className="text-sm sm:text-base flex items-center gap-2">
          <Container className="h-4 w-4 shrink-0" />
          <span className="truncate">Docker - {sanitizeText(server.name)}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex-1 min-h-0 overflow-auto space-y-3 p-3 pt-0">
        <div className="grid grid-cols-3 gap-2 text-center p-2 rounded-lg bg-gradient-to-br from-muted/50 to-muted/20">
          <div className="min-w-0">
            <div className="text-lg sm:text-xl font-bold text-green-600 dark:text-green-400" data-testid="text-docker-running">
              {Math.round(animatedRunning)}
            </div>
            <p className="text-[10px] sm:text-xs text-muted-foreground truncate">Запущено</p>
          </div>
          <div className="min-w-0">
            <div className="text-lg sm:text-xl font-bold text-gray-600 dark:text-gray-400" data-testid="text-docker-stopped">
              {Math.round(animatedStopped)}
            </div>
            <p className="text-[10px] sm:text-xs text-muted-foreground truncate">Стоп</p>
          </div>
          <div className="min-w-0">
            <div className="text-lg sm:text-xl font-bold" data-testid="text-docker-total">
              {Math.round(animatedTotal)}
            </div>
            <p className="text-[10px] sm:text-xs text-muted-foreground truncate">Всего</p>
          </div>
        </div>
        
        <div className={latestMetric.dockerContainersRunning === 0 ? 'hidden' : 'pt-2 border-t space-y-2'}>
          <div className="flex items-center justify-between text-sm gap-2">
            <span className="text-muted-foreground text-xs">CPU</span>
            <span className="font-medium text-xs" data-testid="text-docker-cpu">
              {animatedCpu.toFixed(1)}%
            </span>
          </div>
          <div className="flex items-center justify-between text-sm gap-2">
            <span className="text-muted-foreground text-xs">RAM</span>
            <span className="font-medium text-xs" data-testid="text-docker-ram">
              {formatBytes(latestMetric.dockerRamUsageTotal)}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
});

export default DockerWidget;
