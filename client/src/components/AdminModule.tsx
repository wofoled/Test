import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ChevronLeft, ChevronRight, FileText, Settings, Database, AlertCircle, Activity } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import type { AuditLog } from "@shared/schema";

const ITEMS_PER_PAGE = 20;

const ENTITY_OPTIONS = [
  { value: "all", label: "Все сущности" },
  { value: "notes", label: "Заметки" },
  { value: "categories", label: "Категории" },
  { value: "sites", label: "Сайты" },
  { value: "site-categories", label: "Категории сайтов" },
  { value: "files", label: "Файлы" },
  { value: "file-categories", label: "Категории файлов" },
  { value: "servers", label: "Серверы" },
  { value: "triggers", label: "Триггеры" },
  { value: "reminders", label: "Напоминания" },
];

export default function AdminModule() {
  const isMobile = useIsMobile();
  const [entityFilter, setEntityFilter] = useState<string>("all");
  const [page, setPage] = useState(0);

  const { data: logs, isLoading } = useQuery<AuditLog[]>({
    queryKey: ["/api/audit-logs", { entity: entityFilter !== "all" ? entityFilter : undefined, limit: ITEMS_PER_PAGE, offset: page * ITEMS_PER_PAGE }],
  });

  const formatTimestamp = (timestamp: Date | string) => {
    const date = new Date(timestamp);
    return new Intl.DateTimeFormat("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(date);
  };

  const formatChanges = (changes: string | null) => {
    if (!changes) return "-";
    
    try {
      const parsed = JSON.parse(changes);
      const keys = Object.keys(parsed);
      
      if (keys.length === 0) return "-";
      
      if (keys.length <= 2) {
        return keys.map(key => `${key}: ${JSON.stringify(parsed[key])}`).join(", ");
      }
      
      return `${keys.length} изменений`;
    } catch {
      return changes.length > 50 ? changes.substring(0, 47) + "..." : changes;
    }
  };

  const hasNextPage = logs && logs.length === ITEMS_PER_PAGE;
  const hasPrevPage = page > 0;

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-3xl font-bold" data-testid="text-admin-title">Администрирование</h1>
        <p className="text-muted-foreground mt-1">
          Управление системой и просмотр логов
        </p>
      </div>

      <Tabs defaultValue="audit-logs" className="space-y-6">
        <TabsList>
          <TabsTrigger value="audit-logs" data-testid="tab-audit-logs">
            <FileText className="w-4 h-4 mr-2" />
            Журнал аудита
          </TabsTrigger>
          <TabsTrigger value="settings" data-testid="tab-settings">
            <Settings className="w-4 h-4 mr-2" />
            Настройки
          </TabsTrigger>
        </TabsList>

        <TabsContent value="audit-logs" className="space-y-4">
          <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="w-5 h-5" />
            Логи действий
          </CardTitle>
          <CardDescription>
            Все операции POST/PATCH/DELETE с указанием пользователя, времени и изменений
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <label className="text-sm font-medium">Фильтр по сущности:</label>
              <Select value={entityFilter} onValueChange={(value) => { setEntityFilter(value); setPage(0); }}>
                <SelectTrigger className="w-[200px]" data-testid="select-entity-filter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ENTITY_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {isLoading ? (
            <div className="space-y-2">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : !logs || logs.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground" data-testid="text-no-logs">
              <FileText className="w-12 h-12 mx-auto mb-4 opacity-50" />
              <p>Нет записей в журнале аудита</p>
            </div>
          ) : isMobile ? (
            <>
              <div className="space-y-3">
                {logs.map((log) => (
                  <Card key={log.id} className="p-4" data-testid={`card-audit-log-${log.id}`}>
                    <div className="space-y-2 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-muted-foreground" data-testid={`text-timestamp-${log.id}`}>
                          {formatTimestamp(log.timestamp)}
                        </span>
                        <span className="text-xs" data-testid={`text-user-${log.id}`}>
                          {log.userId}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-muted-foreground min-w-[80px]">Действие:</span>
                        <span className="font-mono text-xs" data-testid={`text-action-${log.id}`}>{log.action}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-muted-foreground min-w-[80px]">Сущность:</span>
                        <span data-testid={`text-entity-${log.id}`}>{log.entity}</span>
                      </div>
                      {log.entityId && (
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-muted-foreground min-w-[80px]">ID:</span>
                          <span className="font-mono text-xs" data-testid={`text-entity-id-${log.id}`}>{log.entityId}</span>
                        </div>
                      )}
                      <div className="flex items-start gap-2">
                        <span className="font-semibold text-muted-foreground min-w-[80px]">Изменения:</span>
                        <span className="flex-1 break-words" data-testid={`text-changes-${log.id}`}>
                          {formatChanges(log.changes)}
                        </span>
                      </div>
                      {log.ip && (
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-muted-foreground min-w-[80px]">IP:</span>
                          <span className="font-mono text-xs" data-testid={`text-ip-${log.id}`}>{log.ip}</span>
                        </div>
                      )}
                    </div>
                  </Card>
                ))}
              </div>

              <div className="flex items-center justify-between pt-4">
                <div className="text-sm text-muted-foreground">
                  Страница {page + 1}
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage(p => p - 1)}
                    disabled={!hasPrevPage}
                    data-testid="button-prev-page"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Назад
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage(p => p + 1)}
                    disabled={!hasNextPage}
                    data-testid="button-next-page"
                  >
                    Вперед
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[180px]">Время</TableHead>
                      <TableHead className="w-[120px]">Пользователь</TableHead>
                      <TableHead className="w-[200px]">Действие</TableHead>
                      <TableHead className="w-[150px]">Сущность</TableHead>
                      <TableHead className="w-[120px]">ID сущности</TableHead>
                      <TableHead>Изменения</TableHead>
                      <TableHead className="w-[120px]">IP</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logs.map((log) => (
                      <TableRow key={log.id} data-testid={`row-audit-log-${log.id}`}>
                        <TableCell className="font-mono text-xs" data-testid={`text-timestamp-${log.id}`}>
                          {formatTimestamp(log.timestamp)}
                        </TableCell>
                        <TableCell data-testid={`text-user-${log.id}`}>
                          {log.userId}
                        </TableCell>
                        <TableCell className="font-mono text-xs" data-testid={`text-action-${log.id}`}>
                          {log.action}
                        </TableCell>
                        <TableCell data-testid={`text-entity-${log.id}`}>
                          {log.entity}
                        </TableCell>
                        <TableCell className="font-mono text-xs" data-testid={`text-entity-id-${log.id}`}>
                          {log.entityId || "-"}
                        </TableCell>
                        <TableCell className="max-w-[300px] truncate" data-testid={`text-changes-${log.id}`}>
                          {formatChanges(log.changes)}
                        </TableCell>
                        <TableCell className="font-mono text-xs" data-testid={`text-ip-${log.id}`}>
                          {log.ip || "-"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="flex items-center justify-between">
                <div className="text-sm text-muted-foreground">
                  Страница {page + 1}
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage(p => p - 1)}
                    disabled={!hasPrevPage}
                    data-testid="button-prev-page"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Назад
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage(p => p + 1)}
                    disabled={!hasNextPage}
                    data-testid="button-next-page"
                  >
                    Вперед
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
        </TabsContent>

        <TabsContent value="settings" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Database className="w-5 h-5" />
                Политики хранения данных
              </CardTitle>
              <CardDescription>
                Настройка периодов хранения различных типов данных
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid gap-4 md:grid-cols-3">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Activity className="w-4 h-4" />
                      Метрики
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">30 дней</div>
                    <p className="text-xs text-muted-foreground mt-1">
                      METRICS_RETENTION_DAYS
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <AlertCircle className="w-4 h-4" />
                      История алертов
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">90 дней</div>
                    <p className="text-xs text-muted-foreground mt-1">
                      ALERT_HISTORY_RETENTION_DAYS
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <FileText className="w-4 h-4" />
                      Логи аудита
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold">180 дней</div>
                    <p className="text-xs text-muted-foreground mt-1">
                      AUDIT_LOGS_RETENTION_DAYS
                    </p>
                  </CardContent>
                </Card>
              </div>

              <div className="rounded-lg border p-4 bg-muted/50">
                <p className="text-sm text-muted-foreground">
                  <strong>Информация:</strong> Данные старше указанного периода автоматически удаляются каждые 15 минут.
                  Для изменения периодов хранения настройте переменные окружения на сервере.
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
