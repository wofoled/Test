import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Server, Cpu, HardDrive, MemoryStick, Thermometer, HardDriveDownload, Network, Clock, ListOrdered, Container, Globe, Info } from "lucide-react";
import { sanitizeText } from "@/lib/sanitize";
import { memo } from "react";
import type { Server as ServerType, Metric } from "@shared/schema";
import { useCountUp } from "@/hooks/useCountUp";
import { formatUptime, formatRelativeTime } from "@/lib/utils";

interface ServerCardWidgetProps {
  serverId: string;
  colorTheme?: string;
  visibleMetrics?: string[];
}

const ServerCardWidget = memo(function ServerCardWidget({ serverId, colorTheme, visibleMetrics = [] }: ServerCardWidgetProps) {
  const { data: servers = [] } = useQuery<ServerType[]>({
    queryKey: ["/api/servers"],
  });

  const server = servers.find(s => s.id === serverId);

  const { data: metrics = [] } = useQuery<Metric[]>({
    queryKey: [`/api/metrics/${serverId}`],
    enabled: !!server,
  });

  const latestMetric = metrics[0];

  const isOnline = server?.status === "online";
  const cpuUsage = latestMetric?.cpuUsage || 0;
  const ramUsage = latestMetric?.ramTotal && latestMetric?.ramUsed 
    ? Math.round((latestMetric.ramUsed / latestMetric.ramTotal) * 100) 
    : 0;
  const diskUsage = latestMetric?.diskTotal && latestMetric?.diskUsed 
    ? Math.round((latestMetric.diskUsed / latestMetric.diskTotal) * 100) 
    : 0;
  const cpuTemp = latestMetric?.cpuTemperature;
  const diskReadMBs = latestMetric?.diskReadBytes !== null && latestMetric?.diskReadBytes !== undefined 
    ? (latestMetric.diskReadBytes / 1024 / 1024).toFixed(1) 
    : null;
  const diskWriteMBs = latestMetric?.diskWriteBytes !== null && latestMetric?.diskWriteBytes !== undefined 
    ? (latestMetric.diskWriteBytes / 1024 / 1024).toFixed(1) 
    : null;
  const networkRxMBs = latestMetric?.networkRx !== null && latestMetric?.networkRx !== undefined 
    ? (latestMetric.networkRx / 1024 / 1024).toFixed(2) 
    : null;
  const networkTxMBs = latestMetric?.networkTx !== null && latestMetric?.networkTx !== undefined 
    ? (latestMetric.networkTx / 1024 / 1024).toFixed(2) 
    : null;

  const uptime = latestMetric?.uptime || 0;
  const processes = latestMetric?.processes || 0;
  const dockerTotal = latestMetric?.dockerContainersTotal || 0;
  const dockerRunning = latestMetric?.dockerContainersRunning || 0;
  const dockerStopped = latestMetric?.dockerContainersStopped || 0;
  const hasDocker = dockerTotal > 0;

  const animatedCpu = useCountUp({ end: cpuUsage, duration: 800 });
  const animatedRam = useCountUp({ end: ramUsage, duration: 800 });
  const animatedDisk = useCountUp({ end: diskUsage, duration: 800 });
  const animatedTemp = useCountUp({ end: cpuTemp || 0, duration: 800 });
  const animatedProcesses = useCountUp({ end: processes, duration: 800 });

  if (!server) {
    return (
      <Card className="h-full flex flex-col" data-testid="widget-server-card-empty">
        <CardContent className="flex items-center justify-center flex-1">
          <p className="text-sm text-muted-foreground">Сервер не найден</p>
        </CardContent>
      </Card>
    );
  }

  const shouldShowMetric = (metricId: string) => {
    if (visibleMetrics.length === 0) return true;
    
    if (metricId === 'network') {
      return visibleMetrics.includes('network') || 
             visibleMetrics.includes('networkRx') || 
             visibleMetrics.includes('networkTx');
    }
    
    return visibleMetrics.includes(metricId);
  };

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
    <Card className={`h-full flex flex-col ${getThemeClasses()}`} data-testid={`widget-server-card-${serverId}`}>
      <CardHeader className="p-2 pb-1 md:p-3 md:pb-2 lg:p-5 lg:pb-3 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm md:text-base lg:text-xl flex items-center gap-2 min-w-0 flex-1">
            <Server className="h-4 w-4 md:h-5 md:w-5 lg:h-6 lg:w-6 shrink-0" />
            <span className="truncate">{sanitizeText(server.name)}</span>
          </CardTitle>
          <Badge variant={isOnline ? "default" : "secondary"} className="shrink-0 text-[10px] md:text-xs lg:text-sm px-1.5 md:px-2 lg:px-3" data-testid={`badge-status-${server.status}`}>
            {isOnline ? "Online" : "Offline"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="flex-1 min-h-0 overflow-auto p-2 pt-0 md:p-3 md:pt-0 lg:p-5 lg:pt-0">
        <div className="space-y-1 md:space-y-1.5 lg:space-y-2">
          <div className={!shouldShowMetric('cpu') ? 'hidden' : 'flex items-center justify-between gap-1.5 md:gap-2 text-xs md:text-sm lg:text-base'}>
            <span className="flex items-center gap-1.5 lg:gap-2 text-muted-foreground">
              <Cpu className="h-3.5 w-3.5 md:h-4 md:w-4 lg:h-5 lg:w-5 shrink-0" />
              <span>CPU</span>
            </span>
            <span className="font-medium" data-testid="text-cpu-usage">{Math.round(animatedCpu)}%</span>
          </div>
          <div className={!shouldShowMetric('ram') ? 'hidden' : 'flex items-center justify-between gap-1.5 md:gap-2 text-xs md:text-sm lg:text-base'}>
            <span className="flex items-center gap-1.5 lg:gap-2 text-muted-foreground">
              <MemoryStick className="h-3.5 w-3.5 md:h-4 md:w-4 lg:h-5 lg:w-5 shrink-0" />
              <span>RAM</span>
            </span>
            <span className="font-medium" data-testid="text-ram-usage">{Math.round(animatedRam)}%</span>
          </div>
          <div className={!shouldShowMetric('disk') ? 'hidden' : 'flex items-center justify-between gap-1.5 md:gap-2 text-xs md:text-sm lg:text-base'}>
            <span className="flex items-center gap-1.5 lg:gap-2 text-muted-foreground">
              <HardDrive className="h-3.5 w-3.5 md:h-4 md:w-4 lg:h-5 lg:w-5 shrink-0" />
              <span>Disk</span>
            </span>
            <span className="font-medium" data-testid="text-disk-usage">{Math.round(animatedDisk)}%</span>
          </div>
          <div className={!shouldShowMetric('temp') || cpuTemp === null || cpuTemp === undefined ? 'hidden' : 'flex items-center justify-between gap-1.5 md:gap-2 text-xs md:text-sm lg:text-base'}>
            <span className="flex items-center gap-1.5 lg:gap-2 text-muted-foreground">
              <Thermometer className="h-3.5 w-3.5 md:h-4 md:w-4 lg:h-5 lg:w-5 shrink-0" />
              <span>Temp</span>
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <span className="font-medium" data-testid="text-cpu-temp">{animatedTemp.toFixed(0)}°C</span>
              <Badge variant="destructive" className={cpuTemp === null || cpuTemp <= 90 ? 'hidden' : 'text-[10px] px-1 py-0'} data-testid="badge-cpu-temp-critical">
                !
              </Badge>
            </div>
          </div>
          <div className={!shouldShowMetric('io') || (diskReadMBs === null && diskWriteMBs === null) ? 'hidden' : 'flex items-center justify-between gap-1.5 md:gap-2 text-xs md:text-sm lg:text-base'}>
            <span className="flex items-center gap-1.5 lg:gap-2 text-muted-foreground">
              <HardDriveDownload className="h-3.5 w-3.5 md:h-4 md:w-4 lg:h-5 lg:w-5 shrink-0" />
              <span>I/O</span>
            </span>
            <span className="font-medium" data-testid="text-disk-io">
              ↓{diskReadMBs || '0'}/↑{diskWriteMBs || '0'}
            </span>
          </div>
          <div className={!shouldShowMetric('network') || (networkRxMBs === null && networkTxMBs === null) ? 'hidden' : 'flex items-center justify-between gap-1.5 md:gap-2 text-xs md:text-sm lg:text-base'}>
            <span className="flex items-center gap-1.5 lg:gap-2 text-muted-foreground">
              <Network className="h-3.5 w-3.5 md:h-4 md:w-4 lg:h-5 lg:w-5 shrink-0" />
              <span>Net</span>
            </span>
            <span className="font-medium" data-testid="text-network">
              ↓{networkRxMBs || '0'}/↑{networkTxMBs || '0'}
            </span>
          </div>
          <div className={!shouldShowMetric('uptime') || uptime === 0 ? 'hidden' : 'flex items-center justify-between gap-1.5 md:gap-2 text-xs md:text-sm lg:text-base'}>
            <span className="flex items-center gap-1.5 lg:gap-2 text-muted-foreground">
              <Clock className="h-3.5 w-3.5 md:h-4 md:w-4 lg:h-5 lg:w-5 shrink-0" />
              <span>Uptime</span>
            </span>
            <span className="font-medium" data-testid="text-uptime">
              {formatUptime(uptime)}
            </span>
          </div>
          <div className={!shouldShowMetric('processes') || processes === 0 ? 'hidden' : 'flex items-center justify-between gap-1.5 md:gap-2 text-xs md:text-sm lg:text-base'}>
            <span className="flex items-center gap-1.5 lg:gap-2 text-muted-foreground">
              <ListOrdered className="h-3.5 w-3.5 md:h-4 md:w-4 lg:h-5 lg:w-5 shrink-0" />
              <span>Processes</span>
            </span>
            <span className="font-medium" data-testid="text-processes">
              {Math.round(animatedProcesses)}
            </span>
          </div>
          <div className={!shouldShowMetric('docker') || !hasDocker ? 'hidden' : 'flex items-center justify-between gap-1.5 md:gap-2 text-xs md:text-sm lg:text-base'}>
            <span className="flex items-center gap-1.5 lg:gap-2 text-muted-foreground">
              <Container className="h-3.5 w-3.5 md:h-4 md:w-4 lg:h-5 lg:w-5 shrink-0" />
              <span>Docker</span>
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <span className="font-medium" data-testid="text-docker-containers">
                {dockerRunning}/{dockerTotal}
              </span>
              {dockerStopped > 0 && (
                <Badge variant="secondary" className="text-[10px] px-1 py-0" data-testid="badge-docker-stopped">
                  {dockerStopped} off
                </Badge>
              )}
            </div>
          </div>
          <div className={!shouldShowMetric('ip') || (!server.internalIp && !server.externalIp) ? 'hidden' : 'flex items-center justify-between gap-1.5 md:gap-2 text-xs md:text-sm lg:text-base'}>
            <span className="flex items-center gap-1.5 lg:gap-2 text-muted-foreground">
              <Globe className="h-3.5 w-3.5 md:h-4 md:w-4 lg:h-5 lg:w-5 shrink-0" />
              <span>IP</span>
            </span>
            <div className="flex flex-col items-end gap-0.5">
              {server.externalIp && (
                <span className="font-medium text-right" data-testid="text-external-ip">
                  {server.externalIp}
                </span>
              )}
              {server.internalIp && (
                <span className="font-medium text-right text-muted-foreground text-[10px] md:text-xs" data-testid="text-internal-ip">
                  {server.internalIp}
                </span>
              )}
            </div>
          </div>
          <div className={!shouldShowMetric('os') || (!server.osInfo && !server.architecture) ? 'hidden' : 'flex items-center justify-between gap-1.5 md:gap-2 text-xs md:text-sm lg:text-base'}>
            <span className="flex items-center gap-1.5 lg:gap-2 text-muted-foreground">
              <Info className="h-3.5 w-3.5 md:h-4 md:w-4 lg:h-5 lg:w-5 shrink-0" />
              <span>OS</span>
            </span>
            <span className="font-medium text-right truncate" data-testid="text-os-info">
              {server.osInfo && server.architecture ? `${server.osInfo} (${server.architecture})` : (server.osInfo || server.architecture)}
            </span>
          </div>
          <div className={!shouldShowMetric('lastSeen') || isOnline ? 'hidden' : 'flex items-center justify-between gap-1.5 md:gap-2 text-xs md:text-sm lg:text-base'}>
            <span className="flex items-center gap-1.5 lg:gap-2 text-muted-foreground">
              <Clock className="h-3.5 w-3.5 md:h-4 md:w-4 lg:h-5 lg:w-5 shrink-0" />
              <span>Last Seen</span>
            </span>
            <span className="font-medium" data-testid="text-last-seen">
              {formatRelativeTime(server.lastSeen)}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
});

export default ServerCardWidget;
