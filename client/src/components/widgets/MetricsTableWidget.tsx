import { useState, memo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { BarChart3, ArrowUpDown } from "lucide-react";
import { sanitizeText } from "@/lib/sanitize";
import { Server as ServerType, Metric } from "@shared/schema";
import { format } from "date-fns";

interface MetricsTableWidgetProps {
  serverId: string;
  colorTheme?: string;
  limit?: number;
}

const MetricsTableWidget = memo(function MetricsTableWidget({ serverId, colorTheme, limit = 10 }: MetricsTableWidgetProps) {
  const [sortColumn, setSortColumn] = useState<string>("timestamp");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const { data: servers = [] } = useQuery<ServerType[]>({
    queryKey: ["/api/servers"],
  });

  const server = servers.find(s => s.id === serverId);

  const { data: metrics = [] } = useQuery<Metric[]>({
    queryKey: [`/api/metrics/${serverId}`],
    enabled: !!server,
  });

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

  if (!server) {
    return (
      <Card className="h-full flex flex-col" data-testid="widget-metrics-table-empty">
        <CardContent className="flex items-center justify-center flex-1">
          <p className="text-sm text-muted-foreground">Сервер не найден</p>
        </CardContent>
      </Card>
    );
  }

  const handleSort = (column: string) => {
    if (sortColumn === column) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortColumn(column);
      setSortOrder("desc");
    }
  };

  const sortedMetrics = [...metrics].sort((a, b) => {
    let aVal: any;
    let bVal: any;

    switch (sortColumn) {
      case "timestamp":
        aVal = new Date(a.timestamp).getTime();
        bVal = new Date(b.timestamp).getTime();
        break;
      case "cpu":
        aVal = a.cpuUsage ?? 0;
        bVal = b.cpuUsage ?? 0;
        break;
      case "ram":
        aVal = a.ramTotal && a.ramUsed ? (a.ramUsed / a.ramTotal) * 100 : 0;
        bVal = b.ramTotal && b.ramUsed ? (b.ramUsed / b.ramTotal) * 100 : 0;
        break;
      case "disk":
        aVal = a.diskTotal && a.diskUsed ? (a.diskUsed / a.diskTotal) * 100 : 0;
        bVal = b.diskTotal && b.diskUsed ? (b.diskUsed / b.diskTotal) * 100 : 0;
        break;
      default:
        return 0;
    }

    return sortOrder === "asc" ? (aVal > bVal ? 1 : -1) : (aVal < bVal ? 1 : -1);
  }).slice(0, limit);

  return (
    <Card className={`h-full flex flex-col overflow-hidden ${getThemeClasses()}`} data-testid={`widget-metrics-table-${serverId}`}>
      <CardHeader className="p-3 pb-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-xs sm:text-sm flex items-center gap-1.5 min-w-0 flex-1">
            <BarChart3 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{sanitizeText(server.name)}</span>
          </CardTitle>
          <Badge variant={server.status === "online" ? "default" : "secondary"} className="shrink-0 text-[10px] px-1.5" data-testid={`badge-status-${server.status}`}>
            {server.status === "online" ? "On" : "Off"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="flex-1 min-h-0 overflow-auto p-2 pt-0">
        {sortedMetrics.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <p className="text-xs text-muted-foreground">Нет данных</p>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="cursor-pointer h-7 px-2 text-[10px]" onClick={() => handleSort("timestamp")} data-testid="header-timestamp">
                    <div className="flex items-center gap-0.5 whitespace-nowrap">
                      Время
                      <ArrowUpDown className="h-2.5 w-2.5 shrink-0" />
                    </div>
                  </TableHead>
                  <TableHead className="cursor-pointer h-7 px-2 text-[10px] text-right" onClick={() => handleSort("cpu")} data-testid="header-cpu">
                    <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                      CPU
                      <ArrowUpDown className="h-2.5 w-2.5 shrink-0" />
                    </div>
                  </TableHead>
                  <TableHead className="cursor-pointer h-7 px-2 text-[10px] text-right" onClick={() => handleSort("ram")} data-testid="header-ram">
                    <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                      RAM
                      <ArrowUpDown className="h-2.5 w-2.5 shrink-0" />
                    </div>
                  </TableHead>
                  <TableHead className="cursor-pointer h-7 px-2 text-[10px] text-right" onClick={() => handleSort("disk")} data-testid="header-disk">
                    <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                      Disk
                      <ArrowUpDown className="h-2.5 w-2.5 shrink-0" />
                    </div>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedMetrics.map((metric, index) => {
                  const ramPercent = metric.ramTotal && metric.ramUsed 
                    ? Math.round((metric.ramUsed / metric.ramTotal) * 100) 
                    : 0;
                  const diskPercent = metric.diskTotal && metric.diskUsed 
                    ? Math.round((metric.diskUsed / metric.diskTotal) * 100) 
                    : 0;
                  
                  return (
                    <TableRow key={metric.id || index} className="hover:bg-muted/50" data-testid={`row-metric-${index}`}>
                      <TableCell className="text-[10px] py-1.5 px-2 whitespace-nowrap" data-testid={`cell-timestamp-${index}`}>
                        {format(new Date(metric.timestamp), "HH:mm")}
                      </TableCell>
                      <TableCell className="text-[10px] py-1.5 px-2 text-right tabular-nums" data-testid={`cell-cpu-${index}`}>
                        {(metric.cpuUsage ?? 0).toFixed(0)}%
                      </TableCell>
                      <TableCell className="text-[10px] py-1.5 px-2 text-right tabular-nums" data-testid={`cell-ram-${index}`}>
                        {ramPercent}%
                      </TableCell>
                      <TableCell className="text-[10px] py-1.5 px-2 text-right tabular-nums" data-testid={`cell-disk-${index}`}>
                        {diskPercent}%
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

export default MetricsTableWidget;
