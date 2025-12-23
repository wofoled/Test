import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Copy, CheckCircle2, CheckCircle, AlertCircle, Wifi, WifiOff } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useQuery } from "@tanstack/react-query";
import type { Server } from "@shared/schema";

interface AgentStatusResponse {
  serverId: string;
  serverName: string;
  status: string;
  lastSeen: string | null;
  lastSeenAgo: string | null;
  wsConnected: boolean;
  hasApiKey: boolean;
  hostname: string | null;
  internalIp: string | null;
  externalIp: string | null;
  osInfo: string | null;
  agentVersion: string | null;
  diagnostics: {
    registrationComplete: boolean;
    ipsDetected: boolean;
    recentActivity: boolean;
  };
}

interface AgentInstallDialogProps {
  server: Server | null;
  isOpen: boolean;
  onClose: () => void;
}

export default function AgentInstallDialog({ server, isOpen, onClose }: AgentInstallDialogProps) {
  const { toast } = useToast();
  const [metricsInterval, setMetricsInterval] = useState("60");
  const [dockerEnabled, setDockerEnabled] = useState(true);
  const [processMonitoringEnabled, setProcessMonitoringEnabled] = useState(false);
  const [processList, setProcessList] = useState("");
  const [copied, setCopied] = useState(false);

  const { data: agentStatus, refetch: refetchStatus } = useQuery<AgentStatusResponse>({
    queryKey: [`/api/servers/${server?.id}/agent-status`],
    enabled: isOpen && !!server,
    refetchInterval: 5000,
  });

  useEffect(() => {
    if (isOpen && server) {
      refetchStatus();
    }
  }, [isOpen, server, refetchStatus]);

  if (!server) return null;

  const generateCurlCommand = () => {
    const hubUrl = window.location.origin;
    const config: Record<string, any> = {
      hub_url: hubUrl,
      api_key: server.apiKey,
      metrics_interval: parseInt(metricsInterval),
      docker_enabled: dockerEnabled,
      auto_update: false,
      enabled_metrics: ["cpu", "ram", "disk", "network", "system"],
    };

    if (dockerEnabled) {
      config.enabled_metrics.push("docker");
    }

    if (processMonitoringEnabled && processList.trim()) {
      config.monitor_processes = processList
        .split("\n")
        .map(p => p.trim())
        .filter(p => p.length > 0);
    }

    const configJson = JSON.stringify(config, null, 2);
    const configBase64 = btoa(unescape(encodeURIComponent(configJson)));
    
    return `curl -fsSL -k ${hubUrl}/install-agent.sh | bash -s -- ${configBase64}`;
  };

  const curlCommand = generateCurlCommand();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(curlCommand);
      setCopied(true);
      toast({
        title: "Скопировано!",
        description: "Команда скопирована в буфер обмена",
      });
      setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      toast({
        title: "Ошибка",
        description: "Не удалось скопировать команду",
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-lg md:max-w-xl" data-testid="dialog-agent-install">
        <DialogHeader className="pb-2">
          <DialogTitle className="text-base">Установка агента мониторинга</DialogTitle>
          <DialogDescription className="text-xs">
            Настройте параметры и выполните команду на сервере
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-[60vh] pr-3">
          <div className="space-y-4">
            <div className="space-y-3">
              <h3 className="font-medium text-sm">Параметры</h3>
              
              <div className="grid grid-cols-2 gap-3 items-center">
                <Label htmlFor="metrics-interval" className="text-sm">Интервал метрик</Label>
                <Select value={metricsInterval} onValueChange={setMetricsInterval}>
                  <SelectTrigger id="metrics-interval" data-testid="select-metrics-interval">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="30">30 сек</SelectItem>
                    <SelectItem value="60">1 мин</SelectItem>
                    <SelectItem value="300">5 мин</SelectItem>
                    <SelectItem value="600">10 мин</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <Label htmlFor="docker-enabled" className="text-sm">Docker мониторинг</Label>
                  <p className="text-xs text-muted-foreground truncate">
                    Контейнеры и ресурсы
                  </p>
                </div>
                <Switch
                  id="docker-enabled"
                  checked={dockerEnabled}
                  onCheckedChange={setDockerEnabled}
                  data-testid="switch-docker-enabled"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <Label htmlFor="process-monitoring" className="text-sm">Мониторинг процессов</Label>
                  <p className="text-xs text-muted-foreground truncate">
                    Конкретные процессы
                  </p>
                </div>
                <Switch
                  id="process-monitoring"
                  checked={processMonitoringEnabled}
                  onCheckedChange={setProcessMonitoringEnabled}
                  data-testid="switch-process-monitoring"
                />
              </div>

              {processMonitoringEnabled && (
                <div className="space-y-1.5">
                  <Label htmlFor="process-list" className="text-sm">Список процессов</Label>
                  <Textarea
                    id="process-list"
                    value={processList}
                    onChange={(e) => setProcessList(e.target.value)}
                    placeholder="nginx&#10;postgres&#10;redis-server"
                    rows={3}
                    className="text-sm resize-none"
                    data-testid="textarea-process-list"
                  />
                  <p className="text-xs text-muted-foreground">
                    По одному на строку
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="font-medium text-sm">Команда установки</h3>
              <div className="relative">
                <pre className="p-3 bg-muted rounded-md text-xs overflow-x-auto font-mono whitespace-pre-wrap break-all" data-testid="text-curl-command">
                  {curlCommand}
                </pre>
                <Button
                  onClick={handleCopy}
                  size="sm"
                  variant="outline"
                  className="absolute top-1.5 right-1.5"
                  data-testid="button-copy-curl"
                >
                  {copied ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 mr-1.5" />
                      Скопировано
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 mr-1.5" />
                      Копировать
                    </>
                  )}
                </Button>
              </div>
              
              <div className="p-3 bg-muted/50 rounded-md">
                <h4 className="font-medium text-xs mb-1.5">Инструкции:</h4>
                <ol className="text-xs text-muted-foreground space-y-0.5 list-decimal list-inside">
                  <li>Скопируйте команду</li>
                  <li>Подключитесь к серверу через SSH</li>
                  <li>Выполните с правами root/sudo</li>
                </ol>
              </div>

              {agentStatus && (
                <div className="p-3 bg-muted/30 rounded-md border space-y-2">
                  <h4 className="font-medium text-xs">Статус агента</h4>
                  
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">WebSocket:</span>
                      <div className="flex items-center gap-1.5">
                        {agentStatus.wsConnected ? (
                          <>
                            <Wifi className="w-3.5 h-3.5 text-green-500" />
                            <span className="text-green-600 dark:text-green-400">Подключено</span>
                          </>
                        ) : (
                          <>
                            <WifiOff className="w-3.5 h-3.5 text-muted-foreground" />
                            <span className="text-muted-foreground">Нет</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Регистрация:</span>
                      <div className="flex items-center gap-1.5">
                        {agentStatus.diagnostics?.registrationComplete ? (
                          <>
                            <CheckCircle className="w-3.5 h-3.5 text-green-500" />
                            <span className="text-green-600 dark:text-green-400">Да</span>
                          </>
                        ) : (
                          <>
                            <AlertCircle className="w-3.5 h-3.5 text-yellow-500" />
                            <span className="text-yellow-600 dark:text-yellow-400">Ожидание</span>
                          </>
                        )}
                      </div>
                    </div>

                    {agentStatus.lastSeenAgo && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Активность:</span>
                        <span className="font-medium">{agentStatus.lastSeenAgo}</span>
                      </div>
                    )}

                    {agentStatus.hostname && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Hostname:</span>
                        <span className="font-mono text-xs truncate max-w-[120px]">{agentStatus.hostname}</span>
                      </div>
                    )}

                    {(agentStatus.internalIp || agentStatus.externalIp) && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">IP:</span>
                        <span className="font-mono text-xs">
                          {agentStatus.externalIp || agentStatus.internalIp}
                        </span>
                      </div>
                    )}

                    {agentStatus.agentVersion && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Версия:</span>
                        <span className="font-mono text-xs">{agentStatus.agentVersion}</span>
                      </div>
                    )}
                  </div>

                  {!agentStatus.diagnostics?.registrationComplete && (
                    <p className="text-xs text-muted-foreground pt-1.5 border-t">
                      Агент ещё не зарегистрирован. Установите его на сервере.
                    </p>
                  )}

                  {agentStatus.diagnostics?.registrationComplete && !agentStatus.wsConnected && (
                    <p className="text-xs text-muted-foreground pt-1.5 border-t">
                      Агент зарегистрирован, но WebSocket не подключен.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </ScrollArea>

        <div className="flex justify-end pt-2 border-t">
          <Button onClick={onClose} size="sm" data-testid="button-close-install-dialog">
            Закрыть
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
