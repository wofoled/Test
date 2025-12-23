import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Server, Activity, AlertCircle } from "lucide-react";
import { memo } from "react";
import type { Server as ServerType } from "@shared/schema";
import { AnimatedCounter } from "@/components/AnimatedCounter";

const ServerStatsWidget = memo(function ServerStatsWidget() {
  const { data: servers = [] } = useQuery<ServerType[]>({
    queryKey: ["/api/servers"],
  });

  const onlineServers = servers.filter(s => s.status === "online").length;
  const offlineServers = servers.filter(s => s.status === "offline").length;
  const totalServers = servers.length;

  return (
    <Card className="h-full flex flex-col" data-testid="widget-server-stats">
      <CardHeader className="pb-2 shrink-0">
        <CardTitle className="text-sm sm:text-base flex items-center gap-2">
          <Activity className="h-4 w-4 shrink-0" />
          <span className="truncate">Статистика серверов</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex-1 min-h-0 flex items-center p-3">
        <div className="grid grid-cols-3 gap-2 w-full">
          <div className="flex flex-col items-center justify-center p-2 rounded-lg bg-muted/50 min-w-0">
            <AnimatedCounter 
              value={totalServers} 
              duration={800} 
              className="text-lg sm:text-xl font-bold" 
              data-testid="text-total-servers"
            />
            <span className="text-[10px] sm:text-xs text-muted-foreground text-center truncate w-full flex items-center justify-center gap-1">
              <Server className="h-3 w-3 shrink-0 hidden sm:block" />
              <span>Всего</span>
            </span>
          </div>
          <div className="flex flex-col items-center justify-center p-2 rounded-lg bg-muted/50 min-w-0">
            <Badge className="bg-gradient-to-r from-green-500 to-green-600 text-white border-0 text-sm sm:text-base px-2" data-testid="badge-online-servers">
              <AnimatedCounter value={onlineServers} duration={800} />
            </Badge>
            <span className="text-[10px] sm:text-xs text-muted-foreground mt-1">Online</span>
          </div>
          <div className="flex flex-col items-center justify-center p-2 rounded-lg bg-muted/50 min-w-0">
            <Badge className="bg-gradient-to-r from-red-500 to-red-600 text-white border-0 text-sm sm:text-base px-2" data-testid="badge-offline-servers">
              <AnimatedCounter value={offlineServers} duration={800} />
            </Badge>
            <span className="text-[10px] sm:text-xs text-muted-foreground mt-1 flex items-center gap-1">
              <AlertCircle className="h-3 w-3 shrink-0 hidden sm:block" />
              <span>Offline</span>
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
});

export default ServerStatsWidget;
