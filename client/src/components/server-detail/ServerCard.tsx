import { memo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { Metric, ServerGroup, ServerUptime } from "@shared/schema";

interface ServerWithMetrics {
  id: string;
  name: string;
  hostname?: string | null;
  groupId?: string | null;
  status?: string;
  latestMetric?: Metric;
  [key: string]: unknown;
}

interface ServerCardProps {
  server: ServerWithMetrics;
  serverGroup?: ServerGroup;
  onDragStart: (serverId: string) => void;
  onClick: (server: ServerWithMetrics) => void;
  getStatusBadge: (server: ServerWithMetrics) => JSX.Element;
  formatBytes: (bytes: number) => string;
}

const ServerCard = memo(function ServerCard({
  server,
  serverGroup,
  onDragStart,
  onClick,
  getStatusBadge,
  formatBytes,
}: ServerCardProps) {
  const { data: uptime } = useQuery<ServerUptime>({
    queryKey: ["/api/servers", server.id, "uptime", "7d"],
    queryFn: async () => {
      const response = await fetch(`/api/servers/${server.id}/uptime?period=7d`);
      if (!response.ok) throw new Error("Failed to fetch uptime");
      return response.json();
    },
  });

  return (
    <Card
      className="cursor-pointer hover-elevate active-elevate-2 h-full overflow-hidden"
      draggable
      onDragStart={() => onDragStart(server.id)}
      onClick={() => onClick(server)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(server);
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`Открыть детали сервера ${server.name}`}
      data-testid={`card-server-${server.id}`}
    >
      <CardHeader className="pb-2 sm:pb-3">
        <div className="flex items-start justify-between gap-3 min-w-0">
          <CardTitle className="text-base sm:text-lg truncate flex-1 min-w-0" data-testid={`text-server-name-${server.id}`}>
            {server.name}
          </CardTitle>
          <div className="shrink-0 mt-0.5">{getStatusBadge(server)}</div>
        </div>
        <div className="flex items-center gap-2 flex-wrap mt-1">
          <p
            className="text-xs sm:text-sm text-muted-foreground truncate max-w-[140px] sm:max-w-[180px] lg:max-w-[220px]"
            title={server.hostname || undefined}
          >
            {server.hostname}
          </p>
          {serverGroup && (
            <Badge variant="outline" className="gap-1.5 text-xs shrink-0" data-testid={`badge-group-${server.id}`}>
              <div className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: serverGroup.color }} />
              <span className="truncate max-w-[70px] sm:max-w-[90px]">{serverGroup.name}</span>
            </Badge>
          )}
          {uptime && (
            <Badge
              variant={uptime.uptime >= 99 ? "default" : uptime.uptime >= 95 ? "secondary" : "destructive"}
              className="gap-1.5 text-xs shrink-0"
              data-testid={`badge-uptime-${server.id}`}
            >
              <Activity className="w-3 h-3 shrink-0" />
              <span className="hidden sm:inline">Uptime:</span> {uptime.uptime.toFixed(1)}%
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        {server.latestMetric ? (
          <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 sm:gap-y-2 text-xs sm:text-sm">
            <span className="text-muted-foreground">CPU</span>
            <span className="font-semibold text-right min-w-0 truncate" data-testid={`text-cpu-${server.id}`}>
              {server.latestMetric.cpuUsage}%
            </span>

            <span className="text-muted-foreground">RAM</span>
            <span className="font-semibold text-right min-w-0 truncate" data-testid={`text-ram-${server.id}`}>
              {Math.round((server.latestMetric.ramUsed / server.latestMetric.ramTotal) * 100)}%
            </span>

            <span className="text-muted-foreground">Диск</span>
            <span className="font-semibold text-right min-w-0 truncate" data-testid={`text-disk-${server.id}`}>
              {Math.round((server.latestMetric.diskUsed / server.latestMetric.diskTotal) * 100)}%
            </span>

            <span className="text-muted-foreground">Сеть</span>
            <div className="font-semibold text-right min-w-0 text-xs sm:text-sm flex items-center justify-end gap-2 sm:gap-3">
              <span className="truncate">↓{formatBytes(server.latestMetric.networkRx)}/s</span>
              <span className="truncate">↑{formatBytes(server.latestMetric.networkTx)}/s</span>
            </div>
          </div>
        ) : (
          <p className="text-xs sm:text-sm text-muted-foreground text-center py-3 sm:py-4">Нет данных</p>
        )}
      </CardContent>
    </Card>
  );
});

export default ServerCard;
