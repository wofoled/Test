import { memo, useMemo } from "react";
import { useQuery, useQueries } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Tag, Circle } from "lucide-react";
import { sanitizeText } from "@/lib/sanitize";
import { Server as ServerType, Metric, ServerTag } from "@shared/schema";
import { formatUptime } from "@/lib/utils";

interface ServersByTagWidgetProps {
  tag: string;
  colorTheme?: string;
}

interface ServerWithMetrics extends ServerType {
  latestMetric?: Metric;
}

const ServersByTagWidget = memo(function ServersByTagWidget({ tag, colorTheme }: ServersByTagWidgetProps) {
  const { data: servers = [] } = useQuery<ServerType[]>({
    queryKey: ["/api/servers"],
  });

  const { data: serverTags = [] } = useQuery<ServerTag[]>({
    queryKey: ["/api/server-tags"],
  });

  const filteredServerIds = serverTags
    .filter(st => st.tag === tag)
    .map(st => st.serverId);

  const filteredServers = servers.filter(s => filteredServerIds.includes(s.id));

  const metricsQueries = useQueries({
    queries: filteredServers.map(server => ({
      queryKey: [`/api/metrics/${server.id}`],
      enabled: !!server,
    })),
  });

  const serversWithMetrics: ServerWithMetrics[] = useMemo(() => {
    return filteredServers.map((server, index) => {
      const metrics = (metricsQueries[index]?.data as Metric[]) || [];
      const latestMetric = metrics[0];
      return {
        ...server,
        latestMetric,
      };
    });
  }, [filteredServers, metricsQueries]);

  const getThemeClasses = () => {
    if (!colorTheme || colorTheme === 'default') return '';
    const themeMap: Record<string, string> = {
      blue: 'border-blue-500',
      green: 'border-green-500',
      red: 'border-red-500',
      purple: 'border-purple-500',
      orange: 'border-orange-500',
    };
    return themeMap[colorTheme] || '';
  };

  return (
    <Card className={`h-full flex flex-col overflow-hidden ${getThemeClasses()}`} data-testid={`widget-servers-by-tag-${tag}`}>
      <CardHeader className="p-2 pb-1 md:p-3 md:pb-2 shrink-0">
        <CardTitle className="text-xs sm:text-sm md:text-base flex items-center gap-1.5 md:gap-2 min-w-0">
          <Tag className="h-3.5 w-3.5 md:h-4 md:w-4 shrink-0" />
          <span className="truncate">{sanitizeText(tag)}</span>
          <Badge variant="secondary" className="shrink-0 text-[10px] md:text-xs px-1.5 md:px-2" data-testid="badge-server-count">
            {serversWithMetrics.length}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex-1 min-h-0 overflow-auto p-1.5 pt-0 md:p-2 md:pt-0">
        {serversWithMetrics.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <p className="text-xs md:text-sm text-muted-foreground">Нет серверов с этим тегом</p>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-7 md:h-8 px-2 text-[10px] md:text-xs whitespace-nowrap" data-testid="header-server">
                    Сервер
                  </TableHead>
                  <TableHead className="h-7 md:h-8 px-2 text-[10px] md:text-xs text-right whitespace-nowrap" data-testid="header-uptime">
                    Uptime
                  </TableHead>
                  <TableHead className="h-7 md:h-8 px-2 text-[10px] md:text-xs text-right whitespace-nowrap" data-testid="header-cpu">
                    CPU
                  </TableHead>
                  <TableHead className="h-7 md:h-8 px-2 text-[10px] md:text-xs text-right whitespace-nowrap" data-testid="header-ram">
                    RAM
                  </TableHead>
                  <TableHead className="h-7 md:h-8 px-2 text-[10px] md:text-xs text-right whitespace-nowrap" data-testid="header-disk">
                    Disk
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {serversWithMetrics.map((server, index) => {
                  const metric = server.latestMetric;
                  const isOnline = server.status === "online";
                  const cpuUsage = metric?.cpuUsage || 0;
                  const ramUsage = metric?.ramTotal && metric?.ramUsed 
                    ? Math.round((metric.ramUsed / metric.ramTotal) * 100) 
                    : 0;
                  const diskUsage = metric?.diskTotal && metric?.diskUsed 
                    ? Math.round((metric.diskUsed / metric.diskTotal) * 100) 
                    : 0;
                  const uptime = metric?.uptime || 0;
                  
                  return (
                    <TableRow 
                      key={server.id} 
                      className="hover:bg-muted/50" 
                      data-testid={`row-server-${index}`}
                    >
                      <TableCell className="text-[10px] md:text-xs py-1.5 px-2" data-testid={`cell-name-${index}`}>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Circle 
                            className={`h-1.5 w-1.5 md:h-2 md:w-2 shrink-0 fill-current ${isOnline ? 'text-green-500' : 'text-gray-400'}`}
                          />
                          <span className="truncate font-medium">{sanitizeText(server.name)}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-[10px] md:text-xs py-1.5 px-2 text-right tabular-nums whitespace-nowrap" data-testid={`cell-uptime-${index}`}>
                        {isOnline && uptime > 0 ? formatUptime(uptime) : '-'}
                      </TableCell>
                      <TableCell className="text-[10px] md:text-xs py-1.5 px-2 text-right tabular-nums whitespace-nowrap" data-testid={`cell-cpu-${index}`}>
                        {isOnline ? (
                          <span className={cpuUsage > 80 ? 'text-red-500 font-semibold' : cpuUsage > 60 ? 'text-orange-500' : ''}>
                            {Math.round(cpuUsage)}%
                          </span>
                        ) : '-'}
                      </TableCell>
                      <TableCell className="text-[10px] md:text-xs py-1.5 px-2 text-right tabular-nums whitespace-nowrap" data-testid={`cell-ram-${index}`}>
                        {isOnline ? (
                          <span className={ramUsage > 80 ? 'text-red-500 font-semibold' : ramUsage > 60 ? 'text-orange-500' : ''}>
                            {ramUsage}%
                          </span>
                        ) : '-'}
                      </TableCell>
                      <TableCell className="text-[10px] md:text-xs py-1.5 px-2 text-right tabular-nums whitespace-nowrap" data-testid={`cell-disk-${index}`}>
                        {isOnline ? (
                          <span className={diskUsage > 80 ? 'text-red-500 font-semibold' : diskUsage > 60 ? 'text-orange-500' : ''}>
                            {diskUsage}%
                          </span>
                        ) : '-'}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
});

export default ServersByTagWidget;
