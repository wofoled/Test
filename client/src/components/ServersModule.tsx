import { useState, useEffect, useRef, useMemo, useCallback, memo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion, AnimatePresence, LayoutGroup } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Plus, Server as ServerIcon, Activity, Cpu, HardDrive, Network, Loader2, AlertTriangle, CheckCircle2, XCircle, Container, Send, FolderOpen, Edit, Trash2, Copy, Layers, Tag, X, Calendar as CalendarIcon, Check, Download, ZoomIn, ZoomOut, Thermometer, RefreshCw, Search, ArrowUpDown, ArrowUp, ArrowDown, Skull, Eye, Terminal, Clock, User, Hash, Pause, Square, RotateCcw, Play, FileText, Info, MoreVertical } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "./EmptyState";
import AgentInstallDialog from "./AgentInstallDialog";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useWebSocket } from "@/hooks/useWebSocket";
import { Badge } from "@/components/ui/badge";
import { Skeleton, SkeletonServerCard } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, ReferenceArea, Legend } from "recharts";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Calendar } from "@/components/ui/calendar";
import { Checkbox } from "@/components/ui/checkbox";
import { insertServerGroupSchema } from "@shared/schema";
import type { Server, Metric, Trigger, AlertHistory, ServerGroup, ServerTag, Aggregates, ServerUptime, ExtendedAnalytics } from "@shared/schema";
import { z } from "zod";
import { format } from "date-fns";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { PullToRefreshIndicator } from "@/components/PullToRefreshIndicator";

interface ServerWithMetrics extends Server {
  latestMetric?: Metric;
}

interface ServerDetailModalProps {
  server: ServerWithMetrics;
  isOpen: boolean;
  onClose: () => void;
}

function ServerDetailModal({ server, isOpen, onClose }: ServerDetailModalProps) {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("overview");
  const [timeRange, setTimeRange] = useState<"1h" | "6h" | "24h" | "7d" | "30d" | "custom">("1h");
  const [customDateRange, setCustomDateRange] = useState<{ from: Date | undefined; to: Date | undefined }>({ from: undefined, to: undefined });
  const [selectedServerIds, setSelectedServerIds] = useState<string[]>([server.id]);
  const [enabledMetrics, setEnabledMetrics] = useState({ cpu: true, ram: true, disk: true, networkRx: false, networkTx: false, diskRead: false, diskWrite: false, cpuTemp: false });
  const [zoomDomain, setZoomDomain] = useState<{ left?: string | number; right?: string | number } | null>(null);
  const [refAreaLeft, setRefAreaLeft] = useState<string | number | null>(null);
  const [refAreaRight, setRefAreaRight] = useState<string | number | null>(null);
  const [triggerName, setTriggerName] = useState("");
  const [metricType, setMetricType] = useState("cpu");
  const [condition, setCondition] = useState(">");
  const [threshold, setThreshold] = useState(80);
  const [processName, setProcessName] = useState("");
  const [dockerContainerId, setDockerContainerId] = useState("");
  const [telegramEnabled, setTelegramEnabled] = useState(false);
  const [escalationInterval, setEscalationInterval] = useState(0);
  const [scheduleType, setScheduleType] = useState<"always" | "working" | "night" | "weekend" | "custom">("always");
  const [customScheduleStart, setCustomScheduleStart] = useState("09:00");
  const [customScheduleEnd, setCustomScheduleEnd] = useState("18:00");
  const [customScheduleDays, setCustomScheduleDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [recoveryNotification, setRecoveryNotification] = useState(true);
  const [editingServer, setEditingServer] = useState({ name: server.name, hostname: server.hostname || "" });
  const [newTag, setNewTag] = useState("");
  const [tagPopoverOpen, setTagPopoverOpen] = useState(false);
  const [aggregatesPeriod, setAggregatesPeriod] = useState<"1h" | "6h" | "24h" | "7d" | "30d">("24h");
  const [uptimePeriod, setUptimePeriod] = useState<"7d" | "30d">("7d");

  // Agent management state
  const [agentVersion, setAgentVersion] = useState<string | null>(null);
  const [agentUpdateStatus, setAgentUpdateStatus] = useState<"checking" | "downloading" | "installing" | "complete" | "failed" | "idle">("idle");
  const [agentUpdateInfo, setAgentUpdateInfo] = useState<{ updateAvailable: boolean; newVersion?: string; currentVersion?: string } | null>(null);
  const [versionBeforeUpdate, setVersionBeforeUpdate] = useState<string | null>(null);
  const [updateStartTime, setUpdateStartTime] = useState<number | null>(null);
  const wasConnectedRef = useRef<boolean | null>(null);
  // Completion latch to prevent duplicate completions from WebSocket and polling paths
  const updateCompletedRef = useRef<boolean>(false);

  // Process management state
  interface ProcessInfo {
    pid: number;
    name: string;
    user: string;
    cpu: number;
    memory: number;
    memoryRss: number;
    memoryVms: number;
    status: string;
    started: string | null;
    command: string;
    ppid: number | null;
    threads: number;
    nice: number | null;
    fds: number;
  }
  const [processes, setProcesses] = useState<ProcessInfo[]>([]);
  const [processesTotal, setProcessesTotal] = useState(0);
  const [processesLoading, setProcessesLoading] = useState(false);
  const [processSearch, setProcessSearch] = useState("");
  const [processStatusFilter, setProcessStatusFilter] = useState<"all" | "running" | "sleeping" | "stopped">("all");
  const [processSortBy, setProcessSortBy] = useState<"cpu" | "memory" | "name" | "pid" | "user" | "threads" | "started">("cpu");
  const [processSortOrder, setProcessSortOrder] = useState<"asc" | "desc">("desc");
  const [selectedProcess, setSelectedProcess] = useState<ProcessInfo | null>(null);
  const [processDetailOpen, setProcessDetailOpen] = useState(false);
  const [killProcessPid, setKillProcessPid] = useState<number | null>(null);
  const [processCommandId, setProcessCommandId] = useState<string | null>(null);
  const [processPage, setProcessPage] = useState(1);
  const processPageSize = 50;

  // Docker container management state
  interface DockerContainer {
    id: string;
    name: string;
    image: string;
    status: string;
    state: string;
    ports: string[];
    cpu: number;
    memory: number;
  }
  interface DockerImage {
    id: string;
    fullId: string;
    tags: string[];
    size: number;
    created: string;
    labels: Record<string, string>;
  }
  const [dockerContainers, setDockerContainers] = useState<DockerContainer[]>([]);
  const [dockerImages, setDockerImages] = useState<DockerImage[]>([]);
  const [dockerLoading, setDockerLoading] = useState(false);
  const [dockerImagesLoading, setDockerImagesLoading] = useState(false);
  const [dockerCommandId, setDockerCommandId] = useState<string | null>(null);
  const [dockerImagesCommandId, setDockerImagesCommandId] = useState<string | null>(null);
  const [dockerActionLoading, setDockerActionLoading] = useState<string | null>(null);
  const [dockerActionCommandId, setDockerActionCommandId] = useState<string | null>(null);
  const [dockerSubTab, setDockerSubTab] = useState<"containers" | "images">("containers");
  const [dockerContainerLogs, setDockerContainerLogs] = useState<string>("");
  const [dockerLogsOpen, setDockerLogsOpen] = useState(false);
  const [dockerLogsContainerId, setDockerLogsContainerId] = useState<string | null>(null);
  const [dockerLogsLoading, setDockerLogsLoading] = useState(false);
  const [dockerInspectData, setDockerInspectData] = useState<Record<string, unknown> | null>(null);
  const [dockerInspectOpen, setDockerInspectOpen] = useState(false);
  const [dockerLogsCommandId, setDockerLogsCommandId] = useState<string | null>(null);
  const [dockerInspectCommandId, setDockerInspectCommandId] = useState<string | null>(null);
  const [dockerPullImage, setDockerPullImage] = useState("");
  const [dockerPullTag, setDockerPullTag] = useState("latest");
  const [dockerPullLoading, setDockerPullLoading] = useState(false);
  const [dockerPruneLoading, setDockerPruneLoading] = useState(false);
  const [dockerPruneCommandId, setDockerPruneCommandId] = useState<string | null>(null);

  // Services management state
  interface ServiceInfo {
    name: string;
    loaded: string;
    active: string;
    sub: string;
    description: string;
    enabled?: boolean;
  }
  const [services, setServices] = useState<ServiceInfo[]>([]);
  const [servicesLoading, setServicesLoading] = useState(false);
  const [servicesCommandId, setServicesCommandId] = useState<string | null>(null);
  const [serviceSearch, setServiceSearch] = useState("");
  const [serviceStatusFilter, setServiceStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [serviceActionLoading, setServiceActionLoading] = useState<string | null>(null);
  const [serviceActionCommandId, setServiceActionCommandId] = useState<string | null>(null);
  const [serviceLogs, setServiceLogs] = useState<string>("");
  const [serviceLogsOpen, setServiceLogsOpen] = useState(false);
  const [serviceLogsLoading, setServiceLogsLoading] = useState(false);
  const [serviceLogsCommandId, setServiceLogsCommandId] = useState<string | null>(null);
  const [serviceLogsName, setServiceLogsName] = useState<string>("");

  // Cron management state
  interface CronJob {
    id: string;
    schedule: string;
    command: string;
    enabled: boolean;
    human: string;
  }
  const [cronJobs, setCronJobs] = useState<CronJob[]>([]);
  const [cronLoading, setCronLoading] = useState(false);
  const [cronCommandId, setCronCommandId] = useState<string | null>(null);
  const [cronAddOpen, setCronAddOpen] = useState(false);
  const [cronNewSchedule, setCronNewSchedule] = useState("0 * * * *");
  const [cronNewCommand, setCronNewCommand] = useState("");
  const [cronNewComment, setCronNewComment] = useState("");
  const [cronActionLoading, setCronActionLoading] = useState<string | null>(null);
  const [cronActionCommandId, setCronActionCommandId] = useState<string | null>(null);
  const cronActionCommandIdRef = useRef<string | null>(null);
  const [deleteCronJobId, setDeleteCronJobId] = useState<string | null>(null);
  const [editCronJobId, setEditCronJobId] = useState<string | null>(null);
  const [editCronSchedule, setEditCronSchedule] = useState("");
  const [editCronCommand, setEditCronCommand] = useState("");
  const [editCronComment, setEditCronComment] = useState("");

  // System operations state
  interface DiskInfo {
    filesystem: string;
    size: number;
    used: number;
    available: number;
    percent: number;
    mountpoint: string;
  }
  interface LargeFile {
    path: string;
    size: string;
    modified: string;
  }
  const [diskUsage, setDiskUsage] = useState<DiskInfo[]>([]);
  const [diskLoading, setDiskLoading] = useState(false);
  const [diskCommandId, setDiskCommandId] = useState<string | null>(null);
  const [largeFiles, setLargeFiles] = useState<LargeFile[]>([]);
  const [largeFilesLoading, setLargeFilesLoading] = useState(false);
  const [largeFilesCommandId, setLargeFilesCommandId] = useState<string | null>(null);
  const [cleanupLoading, setCleanupLoading] = useState(false);
  const [cleanupCommandId, setCleanupCommandId] = useState<string | null>(null);
  const [rebootConfirmOpen, setRebootConfirmOpen] = useState(false);
  const [shutdownConfirmOpen, setShutdownConfirmOpen] = useState(false);
  const [systemActionLoading, setSystemActionLoading] = useState<string | null>(null);

  const { data: metrics = [] } = useQuery<Metric[]>({
    queryKey: ["/api/metrics", server.id],
    enabled: isOpen,
  });

  const getMultiServerMetricsQueryKey = () => {
    if (timeRange === "custom" && customDateRange.from && customDateRange.to) {
      return [
        `/api/metrics?serverIds=${selectedServerIds.join(',')}&start=${customDateRange.from.getTime()}&end=${customDateRange.to.getTime()}`
      ];
    } else if (timeRange !== "custom") {
      return [
        `/api/metrics?serverIds=${selectedServerIds.join(',')}&timeRange=${timeRange}`
      ];
    }
    return null;
  };

  const { data: multiServerMetrics = [], isLoading: isLoadingMultiMetrics } = useQuery<Metric[]>({
    queryKey: getMultiServerMetricsQueryKey() || ["skip"],
    enabled: isOpen && activeTab === "history" && !!getMultiServerMetricsQueryKey(),
  });

  const { data: allServers = [] } = useQuery<Server[]>({
    queryKey: ["/api/servers"],
    enabled: isOpen && activeTab === "history",
  });

  const { data: triggers = [] } = useQuery<Trigger[]>({
    queryKey: ["/api/triggers", server.id],
    enabled: isOpen,
  });

  const { data: alerts = [] } = useQuery<AlertHistory[]>({
    queryKey: ["/api/alerts", server.id],
    enabled: isOpen,
  });

  const { data: serverTags = [] } = useQuery<ServerTag[]>({
    queryKey: ["/api/servers", server.id, "tags"],
    enabled: isOpen,
  });

  const { data: allTags = [] } = useQuery<string[]>({
    queryKey: ["/api/tags"],
    enabled: isOpen,
  });

  const { data: aggregates } = useQuery<Aggregates>({
    queryKey: ["/api/metrics/aggregates", server.id, aggregatesPeriod],
    queryFn: async () => {
      const response = await fetch(`/api/metrics/aggregates/${server.id}?period=${aggregatesPeriod}`);
      if (!response.ok) throw new Error("Failed to fetch aggregates");
      return response.json();
    },
    enabled: isOpen && activeTab === "analytics",
  });

  const { data: uptime } = useQuery<ServerUptime>({
    queryKey: ["/api/servers", server.id, "uptime", uptimePeriod],
    queryFn: async () => {
      const response = await fetch(`/api/servers/${server.id}/uptime?period=${uptimePeriod}`);
      if (!response.ok) throw new Error("Failed to fetch uptime");
      return response.json();
    },
    enabled: isOpen,
  });

  const { data: extendedAnalytics } = useQuery<ExtendedAnalytics>({
    queryKey: ["/api/servers", server.id, "extended-analytics", aggregatesPeriod],
    queryFn: async () => {
      const response = await fetch(`/api/servers/${server.id}/extended-analytics?period=${aggregatesPeriod}`);
      if (!response.ok) throw new Error("Failed to fetch extended analytics");
      return response.json();
    },
    enabled: isOpen && activeTab === "analytics",
  });

  interface TelegramStatus {
    configured: boolean;
    enabled: boolean;
    chatId: string | null;
    botTokenConfigured: boolean;
    botTokenValid: boolean;
    botUsername: string | null;
    tokenError: string | null;
  }

  const { data: telegramStatus, isLoading: telegramStatusLoading } = useQuery<TelegramStatus>({
    queryKey: ["/api/telegram/status", server.id],
    queryFn: async () => {
      const response = await fetch("/api/telegram/status");
      if (!response.ok) throw new Error("Failed to fetch telegram status");
      return response.json();
    },
    enabled: isOpen && activeTab === "triggers",
  });

  const testTelegramMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("POST", "/api/telegram/test", {});
    },
    onSuccess: (data: { success: boolean; message: string; botUsername?: string }) => {
      if (data.success) {
        toast({ 
          title: "Telegram работает", 
          description: data.botUsername ? `Бот: @${data.botUsername}` : data.message 
        });
      } else {
        toast({ 
          title: "Ошибка Telegram", 
          description: data.message || "Не удалось отправить тестовое сообщение", 
          variant: "destructive" 
        });
      }
    },
    onError: (error: any) => {
      toast({ 
        title: "Ошибка Telegram", 
        description: error?.message || "Не удалось проверить Telegram", 
        variant: "destructive" 
      });
    },
  });

  const updateServerMutation = useMutation({
    mutationFn: async (data: { name: string; hostname: string | null }) => {
      return apiRequest("PATCH", `/api/servers/${server.id}`, {
        name: data.name,
        hostname: data.hostname || null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/servers"] });
      toast({ title: "Сервер обновлён", description: "Изменения успешно сохранены" });
    },
  });

  const deleteServerMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("DELETE", `/api/servers/${server.id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/servers"] });
      toast({ title: "Сервер удалён", description: "Сервер успешно удалён" });
      onClose();
    },
  });

  const regenerateKeyMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("POST", `/api/servers/${server.id}/regenerate-key`, {});
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/servers"] });
      toast({ title: "API ключ обновлён", description: "Новый API ключ создан" });
    },
  });

  const createTriggerMutation = useMutation({
    mutationFn: async (triggerData: any) => {
      return apiRequest("POST", "/api/triggers", triggerData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/triggers", server.id] });
      setTriggerName("");
      setThreshold(80);
      toast({ title: "Триггер создан", description: "Триггер успешно добавлен" });
    },
  });

  const deleteTriggerMutation = useMutation({
    mutationFn: async (triggerId: string) => {
      return apiRequest("DELETE", `/api/triggers/${triggerId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/triggers", server.id] });
      toast({ title: "Триггер удалён" });
    },
  });

  const toggleTriggerMutation = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: number }) => {
      return apiRequest("PATCH", `/api/triggers/${id}`, { enabled });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/triggers", server.id] });
    },
  });

  const createTagMutation = useMutation({
    mutationFn: async (tag: string) => {
      return apiRequest("POST", `/api/servers/${server.id}/tags`, { tag });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/servers", server.id, "tags"] });
      queryClient.invalidateQueries({ queryKey: ["/api/tags"] });
      setNewTag("");
      setTagPopoverOpen(false);
      toast({ title: "Тег добавлен" });
    },
    onError: (error: any) => {
      if (error?.message?.includes("already exists")) {
        toast({ title: "Ошибка", description: "Этот тег уже добавлен к серверу", variant: "destructive" });
      } else {
        toast({ title: "Ошибка", description: "Не удалось добавить тег", variant: "destructive" });
      }
    },
  });

  const deleteTagMutation = useMutation({
    mutationFn: async (tagId: string) => {
      return apiRequest("DELETE", `/api/server-tags/${tagId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/servers", server.id, "tags"] });
      queryClient.invalidateQueries({ queryKey: ["/api/tags"] });
      toast({ title: "Тег удалён" });
    },
  });

  const checkAgentUpdateMutation = useMutation({
    mutationFn: async () => {
      setAgentUpdateStatus("checking");
      const result = await apiRequest("POST", `/api/servers/${server.id}/agent/check-update`, {});
      return result;
    },
    onSuccess: () => {
      toast({ 
        title: "Проверка запущена", 
        description: "Ожидаем ответ от агента..." 
      });
    },
    onError: (error: any) => {
      setAgentUpdateStatus("idle");
      toast({ 
        title: "Ошибка проверки обновлений", 
        description: error?.message || "Не удалось отправить команду агенту", 
        variant: "destructive" 
      });
    },
  });

  const forceAgentUpdateMutation = useMutation({
    mutationFn: async () => {
      const result = await apiRequest("POST", `/api/servers/${server.id}/agent/force-update`, {});
      return result;
    },
    onSuccess: (data: any) => {
      // Reset completion latch for new update
      updateCompletedRef.current = false;
      
      // Store version before update and start timing
      setVersionBeforeUpdate(server.agentVersion || agentVersion || null);
      setUpdateStartTime(Date.now());
      
      // Set status to downloading - will transition to installing when agent confirms
      setAgentUpdateStatus("downloading");
      
      toast({ 
        title: "Обновление запущено", 
        description: "Команда отправлена агенту. Ожидание подтверждения..." 
      });
    },
    onError: (error: any) => {
      setAgentUpdateStatus("idle");
      setVersionBeforeUpdate(null);
      setUpdateStartTime(null);
      updateCompletedRef.current = false;
      toast({ 
        title: "Ошибка обновления", 
        description: error?.message || "Не удалось запустить обновление", 
        variant: "destructive" 
      });
    },
  });

  // WebSocket for process commands and agent updates (listen whenever modal is open)
  const { isConnected: wsConnected, lastMessage: wsMessage } = useWebSocket(isOpen);

  // Fetch processes from server
  const fetchProcesses = useCallback(async () => {
    setProcessesLoading(true);
    try {
      const commandId = `proc-${Date.now()}-${Math.random().toString(36).substring(7)}`;
      setProcessCommandId(commandId);
      
      const queryParams = new URLSearchParams({
        sortBy: processSortBy,
        sortOrder: processSortOrder,
        limit: '0',
        ...(processSearch && { search: processSearch }),
        ...(processStatusFilter !== 'all' && { statusFilter: processStatusFilter })
      });
      
      await apiRequest("GET", `/api/servers/${server.id}/processes?${queryParams}`);
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось загрузить список процессов", variant: "destructive" });
      setProcessesLoading(false);
    }
  }, [server.id, processSortBy, processSortOrder, processSearch, processStatusFilter, toast]);

  // Kill process
  const killProcess = useCallback(async (pid: number, signal: string = "TERM") => {
    try {
      await apiRequest("POST", `/api/servers/${server.id}/process/kill`, { pid, signal });
      toast({ title: "Команда отправлена", description: `Сигнал ${signal} отправлен процессу ${pid}` });
      setKillProcessPid(null);
      setTimeout(() => fetchProcesses(), 1000);
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось завершить процесс", variant: "destructive" });
    }
  }, [server.id, toast, fetchProcesses]);

  // Fetch Docker containers
  const fetchDockerContainers = useCallback(async () => {
    setDockerLoading(true);
    try {
      const res = await apiRequest("GET", `/api/servers/${server.id}/docker/containers`);
      const response = await res.json();
      if (response?.commandId) {
        setDockerCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось загрузить контейнеры", variant: "destructive" });
      setDockerLoading(false);
      setDockerCommandId(null);
    }
  }, [server.id, toast]);

  // Fetch Docker images
  const fetchDockerImages = useCallback(async () => {
    setDockerImagesLoading(true);
    try {
      const res = await apiRequest("GET", `/api/servers/${server.id}/docker/images`);
      const response = await res.json();
      if (response?.commandId) {
        setDockerImagesCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось загрузить образы", variant: "destructive" });
      setDockerImagesLoading(false);
      setDockerImagesCommandId(null);
    }
  }, [server.id, toast]);

  // Docker container actions
  const dockerContainerAction = useCallback(async (containerId: string, action: string) => {
    setDockerActionLoading(`${containerId}-${action}`);
    try {
      const res = await apiRequest("POST", `/api/servers/${server.id}/docker/container/${encodeURIComponent(containerId)}`, { action });
      const response = await res.json();
      if (response?.commandId) {
        setDockerActionCommandId(response.commandId);
      }
      toast({ title: "Команда отправлена", description: `Действие ${action} выполняется для контейнера` });
    } catch (error) {
      toast({ title: "Ошибка", description: `Не удалось выполнить ${action}`, variant: "destructive" });
      setDockerActionLoading(null);
      setDockerActionCommandId(null);
    }
  }, [server.id, toast]);

  // Docker get container logs
  const fetchDockerLogs = useCallback(async (containerId: string) => {
    setDockerLogsLoading(true);
    setDockerLogsContainerId(containerId);
    setDockerContainerLogs("");
    setDockerLogsOpen(true);
    try {
      const res = await apiRequest("POST", `/api/servers/${server.id}/docker/container/${encodeURIComponent(containerId)}`, { action: "logs", params: { tail: 500 } });
      const response = await res.json();
      if (response?.commandId) {
        setDockerLogsCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось получить логи", variant: "destructive" });
      setDockerLogsLoading(false);
      setDockerLogsCommandId(null);
    }
  }, [server.id, toast]);

  // Docker inspect container
  const fetchDockerInspect = useCallback(async (containerId: string) => {
    setDockerInspectData(null);
    setDockerInspectOpen(true);
    try {
      const res = await apiRequest("POST", `/api/servers/${server.id}/docker/container/${encodeURIComponent(containerId)}`, { action: "inspect" });
      const response = await res.json();
      if (response?.commandId) {
        setDockerInspectCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось получить информацию", variant: "destructive" });
      setDockerInspectCommandId(null);
    }
  }, [server.id, toast]);

  // Pull Docker image
  const pullDockerImage = useCallback(async () => {
    if (!dockerPullImage.trim()) {
      toast({ title: "Ошибка", description: "Введите имя образа", variant: "destructive" });
      return;
    }
    setDockerPullLoading(true);
    try {
      await apiRequest("POST", `/api/servers/${server.id}/docker/images/pull`, { 
        image: dockerPullImage.trim(), 
        tag: dockerPullTag.trim() || "latest" 
      });
      toast({ title: "Загрузка начата", description: `Загрузка образа ${dockerPullImage}:${dockerPullTag}` });
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось начать загрузку образа", variant: "destructive" });
    } finally {
      setDockerPullLoading(false);
    }
  }, [server.id, dockerPullImage, dockerPullTag, toast]);

  // Remove Docker image
  const removeDockerImage = useCallback(async (imageId: string, force: boolean = false) => {
    setDockerActionLoading(`image-${imageId}`);
    try {
      await apiRequest("DELETE", `/api/servers/${server.id}/docker/images/${encodeURIComponent(imageId)}`, { force });
      toast({ title: "Команда отправлена", description: "Удаление образа запущено" });
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось удалить образ", variant: "destructive" });
    } finally {
      setDockerActionLoading(null);
    }
  }, [server.id, toast]);

  // Prune Docker resources
  const pruneDockerResources = useCallback(async () => {
    setDockerPruneLoading(true);
    try {
      const res = await apiRequest("POST", `/api/servers/${server.id}/docker/prune`, { images: true, containers: true, volumes: false });
      const response = await res.json();
      if (response?.commandId) {
        setDockerPruneCommandId(response.commandId);
      }
      toast({ title: "Очистка запущена", description: "Удаление неиспользуемых ресурсов Docker" });
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось запустить очистку", variant: "destructive" });
      setDockerPruneLoading(false);
      setDockerPruneCommandId(null);
    }
  }, [server.id, toast]);

  // Fetch services list
  const fetchServices = useCallback(async () => {
    setServicesLoading(true);
    try {
      const res = await apiRequest("GET", `/api/servers/${server.id}/services`);
      const response = await res.json();
      if (response?.commandId) {
        setServicesCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось получить список сервисов", variant: "destructive" });
      setServicesLoading(false);
      setServicesCommandId(null);
    }
  }, [server.id, toast]);

  // Service action (start, stop, restart, reload, enable, disable)
  const serviceAction = useCallback(async (serviceName: string, action: string) => {
    setServiceActionLoading(serviceName);
    try {
      const res = await apiRequest("POST", `/api/servers/${server.id}/service/${encodeURIComponent(serviceName)}/${action}`, {});
      const response = await res.json();
      if (response?.commandId) {
        setServiceActionCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: `Не удалось выполнить ${action} для ${serviceName}`, variant: "destructive" });
      setServiceActionLoading(null);
      setServiceActionCommandId(null);
    }
  }, [server.id, toast]);

  // Fetch service logs
  const fetchServiceLogs = useCallback(async (serviceName: string) => {
    setServiceLogsLoading(true);
    setServiceLogsName(serviceName);
    setServiceLogsOpen(true);
    setServiceLogs("");
    try {
      const res = await apiRequest("POST", `/api/servers/${server.id}/service/${encodeURIComponent(serviceName)}/logs`, {});
      const response = await res.json();
      if (response?.commandId) {
        setServiceLogsCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось получить логи сервиса", variant: "destructive" });
      setServiceLogsLoading(false);
      setServiceLogsCommandId(null);
    }
  }, [server.id, toast]);

  // Open edit cron dialog
  const openEditCronDialog = (job: CronJob) => {
    setEditCronJobId(job.id);
    setEditCronSchedule(job.schedule);
    setEditCronCommand(job.command);
    setEditCronComment("");
  };

  // Fetch cron jobs
  const fetchCronJobs = useCallback(async () => {
    setCronLoading(true);
    try {
      const res = await apiRequest("GET", `/api/servers/${server.id}/cron`);
      const response = await res.json();
      if (response?.commandId) {
        setCronCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось получить список cron задач", variant: "destructive" });
      setCronLoading(false);
      setCronCommandId(null);
    }
  }, [server.id, toast]);

  // Add cron job
  const addCronJob = useCallback(async (schedule: string, command: string, comment: string) => {
    setCronActionLoading("add");
    try {
      const res = await apiRequest("POST", `/api/servers/${server.id}/cron/add`, { schedule, command, comment });
      const response = await res.json();
      if (response?.commandId) {
        cronActionCommandIdRef.current = response.commandId;
        setCronActionCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось добавить cron задачу", variant: "destructive" });
      setCronActionLoading(null);
      setCronActionCommandId(null);
      cronActionCommandIdRef.current = null;
    }
  }, [server.id, toast]);

  // Delete cron job
  const deleteCronJob = useCallback(async (jobId: string) => {
    setCronActionLoading(jobId);
    try {
      const res = await apiRequest("DELETE", `/api/servers/${server.id}/cron/${encodeURIComponent(jobId)}`);
      const response = await res.json();
      if (response?.commandId) {
        cronActionCommandIdRef.current = response.commandId;
        setCronActionCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось удалить cron задачу", variant: "destructive" });
      setCronActionLoading(null);
      setCronActionCommandId(null);
      cronActionCommandIdRef.current = null;
    }
  }, [server.id, toast]);

  // Edit cron job
  const editCronJob = useCallback(async (jobId: string, schedule: string, command: string, comment: string) => {
    setCronActionLoading(`edit-${jobId}`);
    try {
      const res = await apiRequest("PUT", `/api/servers/${server.id}/cron/${encodeURIComponent(jobId)}`, { schedule, command, comment });
      const response = await res.json();
      if (response?.commandId) {
        cronActionCommandIdRef.current = response.commandId;
        setCronActionCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось изменить cron задачу", variant: "destructive" });
      setCronActionLoading(null);
      setCronActionCommandId(null);
      cronActionCommandIdRef.current = null;
    }
  }, [server.id, toast]);

  // Toggle cron job (enable/disable)
  const toggleCronJob = useCallback(async (jobId: string, currentlyEnabled: boolean) => {
    setCronActionLoading(`toggle-${jobId}`);
    const action = currentlyEnabled ? "disable" : "enable";
    try {
      const res = await apiRequest("POST", `/api/servers/${server.id}/cron/${encodeURIComponent(jobId)}/${action}`, {});
      const response = await res.json();
      if (response?.commandId) {
        cronActionCommandIdRef.current = response.commandId;
        setCronActionCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: `Не удалось ${currentlyEnabled ? 'отключить' : 'включить'} cron задачу`, variant: "destructive" });
      setCronActionLoading(null);
      setCronActionCommandId(null);
      cronActionCommandIdRef.current = null;
    }
  }, [server.id, toast]);

  // Run cron job now
  const runCronJob = useCallback(async (jobId: string) => {
    setCronActionLoading(`run-${jobId}`);
    try {
      const res = await apiRequest("POST", `/api/servers/${server.id}/cron/${encodeURIComponent(jobId)}/run`, {});
      const response = await res.json();
      if (response?.commandId) {
        cronActionCommandIdRef.current = response.commandId;
        setCronActionCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось запустить cron задачу", variant: "destructive" });
      setCronActionLoading(null);
      setCronActionCommandId(null);
      cronActionCommandIdRef.current = null;
    }
  }, [server.id, toast]);

  // Fetch disk usage
  const fetchDiskUsage = useCallback(async () => {
    setDiskLoading(true);
    try {
      const res = await apiRequest("POST", `/api/servers/${server.id}/system/disk_usage`, {});
      const response = await res.json();
      if (response?.commandId) {
        setDiskCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось получить информацию о диске", variant: "destructive" });
      setDiskLoading(false);
      setDiskCommandId(null);
    }
  }, [server.id, toast]);

  // Find large files
  const findLargeFiles = useCallback(async () => {
    setLargeFilesLoading(true);
    try {
      const res = await apiRequest("POST", `/api/servers/${server.id}/system/find_large_files`, {});
      const response = await res.json();
      if (response?.commandId) {
        setLargeFilesCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось найти большие файлы", variant: "destructive" });
      setLargeFilesLoading(false);
      setLargeFilesCommandId(null);
    }
  }, [server.id, toast]);

  // System cleanup
  const systemCleanup = useCallback(async () => {
    setCleanupLoading(true);
    try {
      const res = await apiRequest("POST", `/api/servers/${server.id}/system/cleanup`, {});
      const response = await res.json();
      if (response?.commandId) {
        setCleanupCommandId(response.commandId);
      }
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось запустить очистку системы", variant: "destructive" });
      setCleanupLoading(false);
      setCleanupCommandId(null);
    }
  }, [server.id, toast]);

  // System reboot
  const systemReboot = useCallback(async () => {
    setSystemActionLoading("reboot");
    try {
      await apiRequest("POST", `/api/servers/${server.id}/system/reboot`, {});
      toast({ title: "Перезагрузка", description: "Команда на перезагрузку отправлена" });
      setRebootConfirmOpen(false);
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось перезагрузить сервер", variant: "destructive" });
    } finally {
      setSystemActionLoading(null);
    }
  }, [server.id, toast]);

  // System shutdown
  const systemShutdown = useCallback(async () => {
    setSystemActionLoading("shutdown");
    try {
      await apiRequest("POST", `/api/servers/${server.id}/system/shutdown`, {});
      toast({ title: "Выключение", description: "Команда на выключение отправлена" });
      setShutdownConfirmOpen(false);
    } catch (error) {
      toast({ title: "Ошибка", description: "Не удалось выключить сервер", variant: "destructive" });
    } finally {
      setSystemActionLoading(null);
    }
  }, [server.id, toast]);

  // Handle WebSocket messages for process commands and agent updates
  useEffect(() => {
    if (wsMessage && wsMessage.type === "command_completed" && wsMessage.serverId === server.id) {
      const command = wsMessage.command || "";
      
      // Handle process list response
      if (wsMessage.success && wsMessage.data?.processes) {
        setProcesses(wsMessage.data.processes);
        setProcessesTotal(wsMessage.data.total || wsMessage.data.processes.length);
        setProcessPage(1);
        setProcessesLoading(false);
      } 
      // Handle agent version response
      else if (wsMessage.success && command === "agent.get_version") {
        if (wsMessage.data?.version) {
          setAgentVersion(wsMessage.data.version);
        }
        setAgentUpdateStatus("idle");
      }
      // Handle check update response
      else if (wsMessage.success && command === "agent.check_update") {
        const { updateAvailable, currentVersion, newVersion } = wsMessage.data || {};
        setAgentUpdateInfo({
          updateAvailable: updateAvailable || false,
          currentVersion: currentVersion || agentVersion,
          newVersion: newVersion || null
        });
        setAgentUpdateStatus("idle");
        if (updateAvailable && newVersion) {
          toast({ 
            title: "Доступно обновление", 
            description: `Новая версия: ${newVersion}` 
          });
        } else {
          toast({ 
            title: "Обновлений нет", 
            description: "У вас установлена последняя версия агента" 
          });
        }
      }
      // Handle agent force_update response
      else if (command === "agent.force_update") {
        if (wsMessage.success) {
          const { message, newVersion, success: updateSuccess, status, previousVersion } = wsMessage.data || {};
          
          console.log("[Update] Received force_update response:", { status, newVersion, updateSuccess, message });
          
          // Check if update is actually available
          if (updateSuccess === false || message?.includes("No update available")) {
            setAgentUpdateStatus("idle");
            setVersionBeforeUpdate(null);
            setUpdateStartTime(null);
            
            toast({ 
              title: "Обновление не требуется", 
              description: message || "У вас уже установлена последняя версия агента" 
            });
          } 
          // Handle complete status from agent (sent right before restart)
          // Guard: only process if we're actually in an update state AND latch not set
          else if (status === "complete" && newVersion && 
                   ["downloading", "installing"].includes(agentUpdateStatus) && 
                   !updateCompletedRef.current) {
            // Set latch to prevent duplicate completions from polling path
            updateCompletedRef.current = true;
            console.log("[Update] Received update complete notification from agent (via WebSocket)");
            const updateDuration = updateStartTime ? Math.round((Date.now() - updateStartTime) / 1000) : 0;
            
            setAgentUpdateStatus("complete");
            setAgentVersion(newVersion);
            setVersionBeforeUpdate(null);
            setUpdateStartTime(null);
            setAgentUpdateInfo(null);
            
            toast({ 
              title: "Обновление завершено", 
              description: `Агент успешно обновлён до версии ${newVersion}${updateDuration > 0 ? ` за ${updateDuration}с` : ''}` 
            });
            
            // Refresh server data
            queryClient.invalidateQueries({ queryKey: ["/api/servers"] });
            
            setTimeout(() => {
              setAgentUpdateStatus("idle");
              // Reset latch after transition to idle
              updateCompletedRef.current = false;
            }, 3000);
          } 
          // Log but ignore complete status if already processed (latch set or state already complete/idle)
          else if (status === "complete" && (updateCompletedRef.current || ["complete", "idle"].includes(agentUpdateStatus))) {
            console.log("[Update] Ignoring duplicate complete notification (latch:", updateCompletedRef.current, ", state:", agentUpdateStatus, ")");
          }
          // Handle downloading status - update initiated
          else if (status === "downloading" && newVersion) {
            console.log("[Update] Update downloading started for version:", newVersion);
            setAgentUpdateStatus("installing");
            
            toast({ 
              title: "Загрузка обновления", 
              description: `Загрузка версии ${newVersion}...` 
            });
          }
          else {
            // Agent confirmed update initiated, now transition to installing state
            console.log("[Update] Generic update response, transitioning to installing");
            setAgentUpdateStatus("installing");
            
            toast({ 
              title: "Обновление начато", 
              description: message || `Агент обновляется до версии ${newVersion}` 
            });
          }
        } else {
          // Handle failure case - wsMessage.success is false
          console.log("[Update] Force update failed:", wsMessage.error);
          setAgentUpdateStatus("failed");
          setVersionBeforeUpdate(null);
          setUpdateStartTime(null);
          updateCompletedRef.current = false;
          
          toast({ 
            title: "Ошибка обновления", 
            description: wsMessage.error || wsMessage.data?.message || "Не удалось обновить агента", 
            variant: "destructive" 
          });
          
          // Reset to idle after showing error
          setTimeout(() => {
            setAgentUpdateStatus("idle");
          }, 3000);
        }
      }
      // Handle Docker list containers response
      else if (wsMessage.success && command === "docker.list_containers") {
        if (wsMessage.commandId !== dockerCommandId) return;
        
        setDockerContainers(wsMessage.data?.containers || []);
        setDockerLoading(false);
        setDockerCommandId(null);
      }
      // Handle Docker list images response
      else if (wsMessage.success && command === "docker.list_images") {
        if (wsMessage.commandId !== dockerImagesCommandId) return;
        
        setDockerImages(wsMessage.data?.images || []);
        setDockerImagesLoading(false);
        setDockerImagesCommandId(null);
      }
      // Handle Docker logs response
      else if (wsMessage.success && command === "docker.logs") {
        if (wsMessage.commandId !== dockerLogsCommandId) return;
        
        const logs = wsMessage.data?.logs || [];
        const logText = logs.map((l: { text: string }) => l.text).join('\n');
        setDockerContainerLogs(logText);
        setDockerLogsLoading(false);
        setDockerLogsCommandId(null);
      }
      // Handle Docker inspect response
      else if (wsMessage.success && command === "docker.inspect") {
        if (wsMessage.commandId !== dockerInspectCommandId) return;
        
        setDockerInspectData(wsMessage.data || null);
        setDockerInspectCommandId(null);
      }
      // Handle Docker container action responses
      else if (wsMessage.success && command.startsWith("docker.")) {
        const actionName = command.replace("docker.", "");
        if (["start", "stop", "restart", "remove", "pause", "unpause"].includes(actionName)) {
          if (wsMessage.commandId !== dockerActionCommandId) return;
          
          toast({ 
            title: "Успешно", 
            description: wsMessage.data?.message || `Действие ${actionName} выполнено` 
          });
          setDockerActionLoading(null);
          setDockerActionCommandId(null);
          setTimeout(() => fetchDockerContainers(), 1000);
        } else if (actionName === "pull_image") {
          toast({ 
            title: "Образ загружен", 
            description: wsMessage.data?.message || "Образ успешно загружен" 
          });
          setDockerPullImage("");
          setDockerPullTag("latest");
          setTimeout(() => fetchDockerImages(), 1000);
        } else if (actionName === "remove_image") {
          toast({ 
            title: "Образ удалён", 
            description: wsMessage.data?.message || "Образ успешно удалён" 
          });
          setTimeout(() => fetchDockerImages(), 1000);
        } else if (actionName === "prune") {
          if (wsMessage.commandId !== dockerPruneCommandId) return;
          
          const { containers, images, volumes } = wsMessage.data || {};
          const parts = [];
          if (containers?.deleted?.length) parts.push(`${containers.deleted.length} контейнеров`);
          if (images?.deleted) parts.push(`${images.deleted} образов`);
          if (volumes?.deleted?.length) parts.push(`${volumes.deleted.length} томов`);
          toast({ 
            title: "Очистка завершена", 
            description: parts.length ? `Удалено: ${parts.join(", ")}` : "Нечего очищать" 
          });
          setDockerPruneLoading(false);
          setDockerPruneCommandId(null);
          setTimeout(() => {
            fetchDockerContainers();
            fetchDockerImages();
          }, 1000);
        }
      }
      // Handle services list response
      else if (wsMessage.success && command === "service.list") {
        if (wsMessage.commandId !== servicesCommandId) return;
        setServices(wsMessage.data?.services || []);
        setServicesLoading(false);
        setServicesCommandId(null);
      }
      // Handle service action responses (start, stop, restart, reload, enable, disable)
      else if (wsMessage.success && command.startsWith("service.") && command !== "service.list" && command !== "service.logs") {
        if (wsMessage.commandId !== serviceActionCommandId) return;
        const actionName = command.replace("service.", "");
        toast({ 
          title: "Успешно", 
          description: wsMessage.data?.message || `Действие ${actionName} выполнено` 
        });
        setServiceActionLoading(null);
        setServiceActionCommandId(null);
        setTimeout(() => fetchServices(), 1000);
      }
      // Handle service logs response
      else if (wsMessage.success && command === "service.logs") {
        if (wsMessage.commandId !== serviceLogsCommandId) return;
        setServiceLogs(wsMessage.data?.logs || "");
        setServiceLogsLoading(false);
        setServiceLogsCommandId(null);
      }
      // Handle cron list response
      else if (wsMessage.success && command === "cron.list") {
        if (wsMessage.commandId !== cronCommandId) return;
        setCronJobs(wsMessage.data?.jobs || []);
        setCronLoading(false);
        setCronCommandId(null);
      }
      // Handle cron add response
      else if (wsMessage.success && command === "cron.add") {
        if (wsMessage.commandId !== cronActionCommandIdRef.current) return;
        toast({ title: "Успешно", description: "Cron задача добавлена" });
        setCronActionLoading(null);
        setCronActionCommandId(null);
        cronActionCommandIdRef.current = null;
        setCronAddOpen(false);
        setCronNewSchedule("0 * * * *");
        setCronNewCommand("");
        setCronNewComment("");
        setTimeout(() => fetchCronJobs(), 1000);
      }
      // Handle cron delete response
      else if (wsMessage.success && command === "cron.delete") {
        if (wsMessage.commandId !== cronActionCommandIdRef.current) return;
        toast({ title: "Успешно", description: "Cron задача удалена" });
        setCronActionLoading(null);
        setCronActionCommandId(null);
        cronActionCommandIdRef.current = null;
        setDeleteCronJobId(null);
        setTimeout(() => fetchCronJobs(), 1000);
      }
      // Handle cron edit response
      else if (wsMessage.success && command === "cron.edit") {
        if (wsMessage.commandId !== cronActionCommandIdRef.current) return;
        toast({ title: "Успешно", description: "Cron задача изменена" });
        setCronActionLoading(null);
        setCronActionCommandId(null);
        cronActionCommandIdRef.current = null;
        setEditCronJobId(null);
        setEditCronSchedule("");
        setEditCronCommand("");
        setEditCronComment("");
        setTimeout(() => fetchCronJobs(), 1000);
      }
      // Handle cron enable response
      else if (wsMessage.success && command === "cron.enable") {
        if (wsMessage.commandId !== cronActionCommandIdRef.current) return;
        toast({ title: "Успешно", description: "Cron задача включена" });
        setCronActionLoading(null);
        setCronActionCommandId(null);
        cronActionCommandIdRef.current = null;
        setTimeout(() => fetchCronJobs(), 1000);
      }
      // Handle cron disable response
      else if (wsMessage.success && command === "cron.disable") {
        if (wsMessage.commandId !== cronActionCommandIdRef.current) return;
        toast({ title: "Успешно", description: "Cron задача отключена" });
        setCronActionLoading(null);
        setCronActionCommandId(null);
        cronActionCommandIdRef.current = null;
        setTimeout(() => fetchCronJobs(), 1000);
      }
      // Handle cron run_now response
      else if (wsMessage.success && command === "cron.run_now") {
        if (wsMessage.commandId !== cronActionCommandIdRef.current) return;
        const output = wsMessage.data?.output || "";
        const error = wsMessage.data?.error || "";
        if (error) {
          toast({ 
            title: "Задача выполнена с ошибкой", 
            description: error.substring(0, 200),
            variant: "destructive"
          });
        } else {
          toast({ 
            title: "Задача выполнена успешно", 
            description: output ? output.substring(0, 200) : "Задача завершена"
          });
        }
        setCronActionLoading(null);
        setCronActionCommandId(null);
        cronActionCommandIdRef.current = null;
      }
      // Handle disk usage response
      else if (wsMessage.success && command === "system.disk_usage") {
        if (wsMessage.commandId !== diskCommandId) return;
        setDiskUsage(wsMessage.data?.disks || []);
        setDiskLoading(false);
        setDiskCommandId(null);
      }
      // Handle find large files response
      else if (wsMessage.success && command === "system.find_large_files") {
        if (wsMessage.commandId !== largeFilesCommandId) return;
        setLargeFiles(wsMessage.data?.files || []);
        setLargeFilesLoading(false);
        setLargeFilesCommandId(null);
      }
      // Handle cleanup response
      else if (wsMessage.success && command === "system.cleanup") {
        if (wsMessage.commandId !== cleanupCommandId) return;
        toast({ 
          title: "Очистка завершена", 
          description: wsMessage.data?.message || "Система очищена" 
        });
        setCleanupLoading(false);
        setCleanupCommandId(null);
        setTimeout(() => fetchDiskUsage(), 1000);
      }
      // Handle errors for all commands
      else if (!wsMessage.success) {
        const errorMsg = wsMessage.error || "Команда не выполнена";
        
        if (command.startsWith("processes.") || processesLoading) {
          toast({ 
            title: "Ошибка", 
            description: errorMsg, 
            variant: "destructive" 
          });
          setProcessesLoading(false);
        } else if (command.startsWith("agent.")) {
          if (command === "agent.check_update") {
            toast({ 
              title: "Ошибка проверки обновлений", 
              description: errorMsg, 
              variant: "destructive" 
            });
            setAgentUpdateStatus("idle");
          } else if (command === "agent.force_update") {
            toast({ 
              title: "Ошибка обновления", 
              description: errorMsg, 
              variant: "destructive" 
            });
            setAgentUpdateStatus("failed");
            setUpdateStartTime(null);
            
            // Reset to idle after 5 seconds
            setTimeout(() => {
              setAgentUpdateStatus("idle");
            }, 5000);
          }
        } else if (command.startsWith("docker.")) {
          // Improved error messages based on error type
          let errorTitle = "Ошибка Docker";
          let errorDescription = errorMsg;
          
          if (errorMsg.toLowerCase().includes("not connected") || errorMsg.toLowerCase().includes("агент не подключён")) {
            errorTitle = "Агент не подключён";
            errorDescription = "Агент не доступен. Убедитесь, что агент запущен на сервере.";
          } else if (errorMsg.toLowerCase().includes("docker not installed") || errorMsg.toLowerCase().includes("docker не установлен")) {
            errorTitle = "Docker не установлен";
            errorDescription = "Docker не установлен на сервере или не запущен.";
          } else if (errorMsg.toLowerCase().includes("permission denied") || errorMsg.toLowerCase().includes("доступ запрещён")) {
            errorTitle = "Нет прав доступа";
            errorDescription = "Недостаточно прав для выполнения Docker операции.";
          }
          
          toast({ 
            title: errorTitle, 
            description: errorDescription, 
            variant: "destructive" 
          });
          
          // Clear all Docker loading states and commandIds
          setDockerLoading(false);
          setDockerImagesLoading(false);
          setDockerLogsLoading(false);
          setDockerActionLoading(null);
          setDockerPruneLoading(false);
          setDockerCommandId(null);
          setDockerImagesCommandId(null);
          setDockerLogsCommandId(null);
          setDockerInspectCommandId(null);
          setDockerActionCommandId(null);
          setDockerPruneCommandId(null);
        } else if (command.startsWith("service.")) {
          toast({ 
            title: "Ошибка сервиса", 
            description: errorMsg, 
            variant: "destructive" 
          });
          setServicesLoading(false);
          setServiceActionLoading(null);
          setServiceLogsLoading(false);
          setServicesCommandId(null);
          setServiceActionCommandId(null);
          setServiceLogsCommandId(null);
        } else if (command.startsWith("cron.")) {
          toast({ 
            title: "Ошибка cron", 
            description: errorMsg, 
            variant: "destructive" 
          });
          setCronLoading(false);
          setCronActionLoading(null);
          setCronCommandId(null);
          setCronActionCommandId(null);
          cronActionCommandIdRef.current = null;
        } else if (command.startsWith("system.")) {
          toast({ 
            title: "Ошибка системы", 
            description: errorMsg, 
            variant: "destructive" 
          });
          setDiskLoading(false);
          setLargeFilesLoading(false);
          setCleanupLoading(false);
          setSystemActionLoading(null);
          setDiskCommandId(null);
          setLargeFilesCommandId(null);
          setCleanupCommandId(null);
        }
      }
    }
  }, [wsMessage, server.id, toast, processesLoading, agentVersion, queryClient, fetchDockerContainers, fetchDockerImages, servicesCommandId, serviceActionCommandId, serviceLogsCommandId, cronCommandId, cronActionCommandId, diskCommandId, largeFilesCommandId, cleanupCommandId, fetchServices, fetchCronJobs, fetchDiskUsage]);

  // Periodic version check during update process
  // Check server version immediately and then every 15 seconds to detect successful update
  useEffect(() => {
    if (!["downloading", "installing"].includes(agentUpdateStatus) || !versionBeforeUpdate) {
      return;
    }

    // First check immediately after 5 seconds (give agent time to process)
    const firstCheckTimeout = setTimeout(() => {
      queryClient.invalidateQueries({ queryKey: ["/api/servers"] });
    }, 5000);

    // Then check every 15 seconds
    const intervalId = setInterval(() => {
      queryClient.invalidateQueries({ queryKey: ["/api/servers"] });
    }, 15000);

    // Timeout after 2 minutes - if update hasn't completed by then, reset state
    const updateTimeout = setTimeout(() => {
      if (agentUpdateStatus === "downloading" || agentUpdateStatus === "installing") {
        console.log("[Update] Timeout reached, resetting update state");
        toast({ 
          title: "Превышено время ожидания", 
          description: "Обновление агента заняло слишком много времени. Проверьте статус вручную.", 
          variant: "destructive" 
        });
        setAgentUpdateStatus("idle");
        setVersionBeforeUpdate(null);
        setUpdateStartTime(null);
      }
    }, 120000); // 2 minutes

    return () => {
      clearTimeout(firstCheckTimeout);
      clearTimeout(updateTimeout);
      clearInterval(intervalId);
    };
  }, [agentUpdateStatus, versionBeforeUpdate, queryClient, toast]);

  // Detect successful update when version changes (fallback detection via polling)
  useEffect(() => {
    const currentVersion = server.agentVersion;
    
    // Guard: only trigger completion if we're in an active update state AND latch not set
    // This prevents duplicate completions if WebSocket already notified us
    if (
      versionBeforeUpdate && 
      currentVersion && 
      currentVersion !== versionBeforeUpdate &&
      ["downloading", "installing"].includes(agentUpdateStatus) &&
      !updateCompletedRef.current
    ) {
      // Set latch to prevent duplicate completions from WebSocket path
      updateCompletedRef.current = true;
      console.log("[Update] Detected version change via polling:", versionBeforeUpdate, "->", currentVersion);
      const updateDuration = updateStartTime ? Math.round((Date.now() - updateStartTime) / 1000) : 0;
      
      setAgentUpdateStatus("complete");
      setAgentVersion(currentVersion);
      setVersionBeforeUpdate(null);
      setUpdateStartTime(null);
      setAgentUpdateInfo(null);
      
      toast({ 
        title: "Обновление завершено", 
        description: `Агент успешно обновлён до версии ${currentVersion}${updateDuration > 0 ? ` за ${updateDuration}с` : ''}` 
      });
      
      queryClient.invalidateQueries({ queryKey: ["/api/servers"] });
      
      setTimeout(() => {
        setAgentUpdateStatus("idle");
        // Reset latch after transition to idle
        updateCompletedRef.current = false;
      }, 3000);
    }
  }, [server.agentVersion, versionBeforeUpdate, agentUpdateStatus, toast, queryClient, updateStartTime]);

  // Sync editingServer state when server prop changes
  useEffect(() => {
    setEditingServer({ name: server.name, hostname: server.hostname || "" });
  }, [server.id, server.name, server.hostname]);

  // Sync agentVersion state when server.agentVersion changes
  useEffect(() => {
    setAgentVersion(server.agentVersion || null);
  }, [server.agentVersion]);

  // Detect WebSocket reconnection during agent update and poll for new version
  useEffect(() => {
    // Track previous connection state
    const wasConnected = wasConnectedRef.current;
    wasConnectedRef.current = wsConnected;

    // Detect reconnection (was disconnected, now connected)
    if (wasConnected === false && wsConnected === true) {
      console.log("[Update] WebSocket reconnected");
      
      // If we're in an update state, poll for version immediately
      if (["downloading", "installing"].includes(agentUpdateStatus)) {
        console.log("[Update] Detected reconnection during update, polling for version...");
        
        // Invalidate server data to get updated version
        queryClient.invalidateQueries({ queryKey: ["/api/servers"] });
        
        // Also check after a short delay (agent may need time to fully restart)
        setTimeout(() => {
          queryClient.invalidateQueries({ queryKey: ["/api/servers"] });
        }, 3000);
      }
      
      // If Docker tab is active and was loading, refresh data
      if (activeTab === "docker" && (dockerLoading || dockerImagesLoading)) {
        console.log("[Docker] Detected reconnection while loading, refreshing...");
        setDockerLoading(false);
        setDockerImagesLoading(false);
        setDockerCommandId(null);
        setDockerImagesCommandId(null);
        // Retry fetching Docker data
        setTimeout(() => {
          fetchDockerContainers();
          fetchDockerImages();
        }, 1000);
      }
    }
  }, [wsConnected, agentUpdateStatus, queryClient, activeTab, dockerLoading, dockerImagesLoading, fetchDockerContainers, fetchDockerImages]);

  // Cleanup stale process references when processes list changes
  // This prevents "Cannot read properties of undefined" errors during race conditions
  useEffect(() => {
    // Clear selectedProcess if it's no longer in the list
    if (selectedProcess && processes.length > 0) {
      const stillExists = processes.some(p => p.pid === selectedProcess.pid);
      if (!stillExists) {
        setSelectedProcess(null);
        setProcessDetailOpen(false);
      }
    }
    // Clear killProcessPid if process no longer exists
    if (killProcessPid !== null && processes.length > 0) {
      const stillExists = processes.some(p => p.pid === killProcessPid);
      if (!stillExists) {
        setKillProcessPid(null);
      }
    }
  }, [processes, selectedProcess, killProcessPid]);

  // Auto-fetch processes when tab is opened
  const [processesInitialized, setProcessesInitialized] = useState(false);
  useEffect(() => {
    if (isOpen && activeTab === "processes" && !processesInitialized) {
      setProcessesInitialized(true);
      fetchProcesses();
    }
    if (!isOpen) {
      setProcessesInitialized(false);
    }
  }, [isOpen, activeTab, processesInitialized, fetchProcesses]);

  // Auto-fetch Docker data when tab is opened
  const [dockerInitialized, setDockerInitialized] = useState(false);
  useEffect(() => {
    if (isOpen && activeTab === "docker" && !dockerInitialized) {
      setDockerInitialized(true);
      fetchDockerContainers();
      fetchDockerImages();
    }
    if (!isOpen) {
      setDockerInitialized(false);
    }
  }, [isOpen, activeTab, dockerInitialized, fetchDockerContainers, fetchDockerImages]);

  // Auto-fetch services when tab is opened
  const [servicesInitialized, setServicesInitialized] = useState(false);
  useEffect(() => {
    if (isOpen && activeTab === "services" && !servicesInitialized) {
      setServicesInitialized(true);
      fetchServices();
    }
    if (!isOpen) {
      setServicesInitialized(false);
    }
  }, [isOpen, activeTab, servicesInitialized, fetchServices]);

  // Auto-fetch cron jobs when tab is opened
  const [cronInitialized, setCronInitialized] = useState(false);
  useEffect(() => {
    if (isOpen && activeTab === "cron" && !cronInitialized) {
      setCronInitialized(true);
      fetchCronJobs();
    }
    if (!isOpen) {
      setCronInitialized(false);
    }
  }, [isOpen, activeTab, cronInitialized, fetchCronJobs]);

  // Auto-fetch disk usage when system tab is opened
  const [systemInitialized, setSystemInitialized] = useState(false);
  useEffect(() => {
    if (isOpen && activeTab === "system" && !systemInitialized) {
      setSystemInitialized(true);
      fetchDiskUsage();
    }
    if (!isOpen) {
      setSystemInitialized(false);
    }
  }, [isOpen, activeTab, systemInitialized, fetchDiskUsage]);

  // Timeout for Docker logs/inspect operations (30 seconds)
  useEffect(() => {
    if (!dockerLogsLoading && !dockerLogsCommandId) return;
    const timeoutId = setTimeout(() => {
      if (dockerLogsLoading) {
        setDockerLogsLoading(false);
        setDockerLogsCommandId(null);
        if (!dockerContainerLogs) {
          setDockerContainerLogs("Превышено время ожидания ответа");
        }
      }
    }, 30000);
    return () => clearTimeout(timeoutId);
  }, [dockerLogsLoading, dockerLogsCommandId, dockerContainerLogs]);

  useEffect(() => {
    if (!dockerInspectOpen || dockerInspectData) return;
    const timeoutId = setTimeout(() => {
      if (dockerInspectOpen && !dockerInspectData) {
        setDockerInspectData({ error: "Превышено время ожидания ответа" });
        setDockerInspectCommandId(null);
      }
    }, 30000);
    return () => clearTimeout(timeoutId);
  }, [dockerInspectOpen, dockerInspectData]);

  // Timeout for Docker list containers operation (60 seconds - server has acknowledgment mechanism)
  useEffect(() => {
    if (!dockerLoading || !dockerCommandId) return;
    const timeoutId = setTimeout(() => {
      if (dockerLoading) {
        setDockerLoading(false);
        setDockerCommandId(null);
        toast({ 
          title: "Таймаут", 
          description: "Не удалось получить список контейнеров. Проверьте подключение агента.", 
          variant: "destructive" 
        });
      }
    }, 60000);
    return () => clearTimeout(timeoutId);
  }, [dockerLoading, dockerCommandId, toast]);

  // Timeout for Docker list images operation (60 seconds - server has acknowledgment mechanism)
  useEffect(() => {
    if (!dockerImagesLoading || !dockerImagesCommandId) return;
    const timeoutId = setTimeout(() => {
      if (dockerImagesLoading) {
        setDockerImagesLoading(false);
        setDockerImagesCommandId(null);
        toast({ 
          title: "Таймаут", 
          description: "Не удалось получить список образов. Проверьте подключение агента.", 
          variant: "destructive" 
        });
      }
    }, 60000);
    return () => clearTimeout(timeoutId);
  }, [dockerImagesLoading, dockerImagesCommandId, toast]);

  // Timeout for Docker container actions (60 seconds - more time for start/stop operations)
  useEffect(() => {
    if (!dockerActionLoading || !dockerActionCommandId) return;
    const timeoutId = setTimeout(() => {
      if (dockerActionLoading) {
        setDockerActionLoading(null);
        setDockerActionCommandId(null);
        toast({ 
          title: "Таймаут", 
          description: "Превышено время ожидания выполнения действия", 
          variant: "destructive" 
        });
      }
    }, 60000);
    return () => clearTimeout(timeoutId);
  }, [dockerActionLoading, dockerActionCommandId, toast]);

  // Timeout for Docker prune operation (90 seconds - cleanup can be slow)
  useEffect(() => {
    if (!dockerPruneLoading || !dockerPruneCommandId) return;
    const timeoutId = setTimeout(() => {
      if (dockerPruneLoading) {
        setDockerPruneLoading(false);
        setDockerPruneCommandId(null);
        toast({ 
          title: "Таймаут", 
          description: "Превышено время ожидания очистки ресурсов", 
          variant: "destructive" 
        });
      }
    }, 90000);
    return () => clearTimeout(timeoutId);
  }, [dockerPruneLoading, dockerPruneCommandId, toast]);

  // Reset Docker modal states when closing
  useEffect(() => {
    if (!dockerLogsOpen) {
      setDockerLogsLoading(false);
      setDockerLogsCommandId(null);
    }
    if (!dockerInspectOpen) {
      setDockerInspectData(null);
      setDockerInspectCommandId(null);
    }
  }, [dockerLogsOpen, dockerInspectOpen]);

  // Pagination
  const paginatedProcesses = useMemo(() => {
    const start = (processPage - 1) * processPageSize;
    return processes.slice(start, start + processPageSize);
  }, [processes, processPage, processPageSize]);

  const totalPages = Math.ceil(processes.length / processPageSize);

  // Handle sort - just update state, effect will trigger fetch
  const handleProcessSort = useCallback((column: typeof processSortBy) => {
    if (processSortBy === column) {
      setProcessSortOrder(processSortOrder === "asc" ? "desc" : "asc");
    } else {
      setProcessSortBy(column);
      setProcessSortOrder("desc");
    }
  }, [processSortBy, processSortOrder]);

  // Refetch when sort changes (but only if initialized)
  useEffect(() => {
    if (processesInitialized && isOpen && activeTab === "processes") {
      fetchProcesses();
    }
  }, [processSortBy, processSortOrder]);

  // Get sort icon
  const getSortIcon = (column: typeof processSortBy) => {
    if (processSortBy !== column) return <ArrowUpDown className="w-3 h-3 ml-1" />;
    return processSortOrder === "asc" ? <ArrowUp className="w-3 h-3 ml-1" /> : <ArrowDown className="w-3 h-3 ml-1" />;
  };

  // Format process status - handles all psutil status values
  const getStatusBadge = (status: string) => {
    const normalizedStatus = status?.toLowerCase() || 'unknown';
    switch (normalizedStatus) {
      case 'running':
        return <Badge variant="default" className="bg-green-500/20 text-green-600 dark:text-green-400 border-green-500/30">Работает</Badge>;
      case 'sleeping':
      case 'idle':
      case 'waiting':
        return <Badge variant="secondary">Спит</Badge>;
      case 'disk-sleep':
      case 'uninterruptible':
        return <Badge variant="secondary" className="bg-blue-500/20 text-blue-600 dark:text-blue-400 border-blue-500/30">Ожидает I/O</Badge>;
      case 'stopped':
      case 'tracing-stop':
        return <Badge variant="destructive">Остановлен</Badge>;
      case 'zombie':
        return <Badge variant="destructive" className="bg-purple-500/20 text-purple-600 dark:text-purple-400 border-purple-500/30">Зомби</Badge>;
      case 'dead':
        return <Badge variant="destructive" className="bg-gray-500/20 text-gray-600 dark:text-gray-400 border-gray-500/30">Завершён</Badge>;
      case 'waking':
      case 'parked':
        return <Badge variant="outline" className="bg-yellow-500/20 text-yellow-600 dark:text-yellow-400 border-yellow-500/30">Пробуждение</Badge>;
      case 'unknown':
        return <Badge variant="outline">Неизвестно</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  };

  const prepareChartData = () => {
    if (!multiServerMetrics || multiServerMetrics.length === 0) return [];

    const serverMap = new Map(allServers.map(s => [s.id, s]));
    const dataPoints = new Map<number, any>();

    multiServerMetrics.forEach((metric) => {
      const timestamp = new Date(metric.timestamp).getTime();
      const serverName = serverMap.get(metric.serverId)?.name || metric.serverId;

      if (!dataPoints.has(timestamp)) {
        dataPoints.set(timestamp, { 
          timestamp, 
          time: format(new Date(metric.timestamp), 'HH:mm')
        });
      }

      const point = dataPoints.get(timestamp)!;
      const prefix = selectedServerIds.length > 1 ? `${serverName}_` : '';

      point[`${prefix}cpu`] = metric.cpuUsage;
      point[`${prefix}ram`] = Math.round((metric.ramUsed / metric.ramTotal) * 100);
      point[`${prefix}disk`] = Math.round((metric.diskUsed / metric.diskTotal) * 100);
      point[`${prefix}networkRx`] = metric.networkRx !== null && metric.networkRx !== undefined 
        ? (metric.networkRx >= 1024 * 1024 
          ? Math.round(metric.networkRx / 1024 / 1024 * 100) / 100 
          : Math.round(metric.networkRx / 1024 * 10) / 10) 
        : undefined;
      point[`${prefix}networkTx`] = metric.networkTx !== null && metric.networkTx !== undefined 
        ? (metric.networkTx >= 1024 * 1024 
          ? Math.round(metric.networkTx / 1024 / 1024 * 100) / 100 
          : Math.round(metric.networkTx / 1024 * 10) / 10) 
        : undefined;
      point[`${prefix}diskRead`] = metric.diskReadBytes !== null && metric.diskReadBytes !== undefined ? Math.round(metric.diskReadBytes / (1024 * 1024)) : undefined;
      point[`${prefix}diskWrite`] = metric.diskWriteBytes !== null && metric.diskWriteBytes !== undefined ? Math.round(metric.diskWriteBytes / (1024 * 1024)) : undefined;
      point[`${prefix}cpuTemp`] = metric.cpuTemperature !== null && metric.cpuTemperature !== undefined ? metric.cpuTemperature : undefined;
      point[`${prefix}serverId`] = metric.serverId;
    });

    return Array.from(dataPoints.values()).sort((a, b) => a.timestamp - b.timestamp);
  };

  const chartData = prepareChartData();

  const exportToCSV = () => {
    try {
      const headers = ['timestamp', 'server_name', 'metric_name', 'value', 'unit'];
      const rows: string[][] = [headers];

      const serverMap = new Map(allServers.map(s => [s.id, s]));

      multiServerMetrics.forEach((metric) => {
        const serverName = serverMap.get(metric.serverId)?.name || metric.serverId;
        const timestamp = new Date(metric.timestamp).toISOString();

        if (enabledMetrics.cpu) {
          rows.push([timestamp, serverName, 'CPU', metric.cpuUsage.toString(), '%']);
        }
        if (enabledMetrics.ram && metric.ramUsed != null && metric.ramTotal != null) {
          const ramPercent = Math.round((metric.ramUsed / metric.ramTotal) * 100);
          rows.push([timestamp, serverName, 'RAM', ramPercent.toString(), '%']);
        }
        if (enabledMetrics.disk && metric.diskUsed != null && metric.diskTotal != null) {
          const diskPercent = Math.round((metric.diskUsed / metric.diskTotal) * 100);
          rows.push([timestamp, serverName, 'Disk', diskPercent.toString(), '%']);
        }
        if (enabledMetrics.networkRx && metric.networkRx != null) {
          rows.push([timestamp, serverName, 'Network RX', metric.networkRx.toString(), 'bytes/s']);
        }
        if (enabledMetrics.networkTx && metric.networkTx != null) {
          rows.push([timestamp, serverName, 'Network TX', metric.networkTx.toString(), 'bytes/s']);
        }
        if (enabledMetrics.diskRead && metric.diskReadBytes != null) {
          rows.push([timestamp, serverName, 'Disk Read', metric.diskReadBytes.toString(), 'bytes']);
        }
        if (enabledMetrics.diskWrite && metric.diskWriteBytes != null) {
          rows.push([timestamp, serverName, 'Disk Write', metric.diskWriteBytes.toString(), 'bytes']);
        }
        if (enabledMetrics.cpuTemp && metric.cpuTemperature != null) {
          rows.push([timestamp, serverName, 'CPU Temperature', metric.cpuTemperature.toString(), '°C']);
        }
      });

      const csvContent = rows.map(row => row.join(',')).join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `metrics_${Date.now()}.csv`;
      link.click();
      URL.revokeObjectURL(url);

      toast({ title: "Экспорт завершён", description: "CSV файл загружен" });
    } catch (error) {
      toast({ title: "Ошибка экспорта", description: "Не удалось экспортировать данные", variant: "destructive" });
    }
  };

  const handleZoom = () => {
    if (refAreaLeft === refAreaRight || refAreaRight === null) {
      setRefAreaLeft(null);
      setRefAreaRight(null);
      return;
    }

    const left = refAreaLeft as number;
    const right = refAreaRight as number;

    if (left > right) {
      setZoomDomain({ left: right, right: left });
    } else {
      setZoomDomain({ left, right });
    }

    setRefAreaLeft(null);
    setRefAreaRight(null);
  };

  const resetZoom = () => {
    setZoomDomain(null);
    setRefAreaLeft(null);
    setRefAreaRight(null);
  };

  const getChartLines = () => {
    const lines: JSX.Element[] = [];
    const colors = ['hsl(var(--chart-1))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))', 'hsl(var(--chart-4))', 'hsl(var(--chart-5))'];

    selectedServerIds.forEach((serverId, serverIndex) => {
      const serverName = allServers.find(s => s.id === serverId)?.name || serverId;
      const prefix = selectedServerIds.length > 1 ? `${serverName}_` : '';
      const colorIndex = serverIndex % colors.length;

      if (enabledMetrics.cpu) {
        lines.push(
          <Line 
            key={`${serverId}-cpu`}
            type="monotone" 
            dataKey={`${prefix}cpu`}
            stroke={colors[colorIndex]}
            strokeWidth={2}
            name={`${serverName} - CPU`}
            dot={false}
          />
        );
      }
      if (enabledMetrics.ram) {
        lines.push(
          <Line 
            key={`${serverId}-ram`}
            type="monotone" 
            dataKey={`${prefix}ram`}
            stroke={colors[(colorIndex + 1) % colors.length]}
            strokeWidth={2}
            name={`${serverName} - RAM`}
            dot={false}
          />
        );
      }
      if (enabledMetrics.disk) {
        lines.push(
          <Line 
            key={`${serverId}-disk`}
            type="monotone" 
            dataKey={`${prefix}disk`}
            stroke={colors[(colorIndex + 2) % colors.length]}
            strokeWidth={2}
            name={`${serverName} - Disk`}
            dot={false}
          />
        );
      }
      if (enabledMetrics.networkRx) {
        lines.push(
          <Line 
            key={`${serverId}-rx`}
            type="monotone" 
            dataKey={`${prefix}networkRx`}
            stroke={colors[(colorIndex + 3) % colors.length]}
            strokeWidth={2}
            name={`${serverName} - Net RX`}
            dot={false}
          />
        );
      }
      if (enabledMetrics.networkTx) {
        lines.push(
          <Line 
            key={`${serverId}-tx`}
            type="monotone" 
            dataKey={`${prefix}networkTx`}
            stroke={colors[(colorIndex + 4) % colors.length]}
            strokeWidth={2}
            name={`${serverName} - Net TX`}
            dot={false}
          />
        );
      }
      if (enabledMetrics.diskRead) {
        lines.push(
          <Line 
            key={`${serverId}-diskRead`}
            type="monotone" 
            dataKey={`${prefix}diskRead`}
            stroke={colors[(colorIndex + 5) % colors.length]}
            strokeWidth={2}
            name={`${serverName} - Disk Read`}
            dot={false}
          />
        );
      }
      if (enabledMetrics.diskWrite) {
        lines.push(
          <Line 
            key={`${serverId}-diskWrite`}
            type="monotone" 
            dataKey={`${prefix}diskWrite`}
            stroke={colors[(colorIndex + 6) % colors.length]}
            strokeWidth={2}
            name={`${serverName} - Disk Write`}
            dot={false}
          />
        );
      }
      if (enabledMetrics.cpuTemp) {
        lines.push(
          <Line 
            key={`${serverId}-cpuTemp`}
            type="monotone" 
            dataKey={`${prefix}cpuTemp`}
            stroke={colors[(colorIndex + 7) % colors.length]}
            strokeWidth={2}
            name={`${serverName} - CPU Temp`}
            dot={false}
          />
        );
      }
    });

    return lines;
  };

  const isNetworkMetricEnabled = enabledMetrics.networkRx || enabledMetrics.networkTx || enabledMetrics.diskRead || enabledMetrics.diskWrite;
  const isPercentMetricEnabled = enabledMetrics.cpu || enabledMetrics.ram || enabledMetrics.disk;
  const isTempMetricEnabled = enabledMetrics.cpuTemp;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="w-[100vw] max-w-[100vw] sm:w-[95vw] sm:max-w-[95vw] lg:max-w-5xl xl:max-w-6xl h-[100dvh] max-h-[100dvh] sm:h-[90vh] sm:max-h-[90vh] flex flex-col p-0 rounded-none sm:rounded-lg gap-0 left-0 sm:left-[50%] top-0 sm:top-[50%] translate-x-0 sm:-translate-x-1/2 translate-y-0 sm:-translate-y-1/2" data-testid="modal-server-detail">
        <DialogHeader className="px-3 sm:px-6 pt-3 sm:pt-6 pb-2 shrink-0 border-b">
          <div className="flex items-center justify-between gap-2 sm:gap-4">
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-base sm:text-xl truncate" data-testid="text-server-name">{server.name}</DialogTitle>
              <DialogDescription className="truncate text-xs sm:text-sm">{server.hostname}</DialogDescription>
            </div>
            <Badge variant={server.status === "online" ? "default" : "secondary"} className="shrink-0 text-xs">
              {server.status === "online" ? "Online" : "Offline"}
            </Badge>
          </div>
        </DialogHeader>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col overflow-hidden min-h-0">
          <div className="px-2 sm:px-6 py-1.5 sm:py-2 border-b shrink-0 overflow-hidden">
            <ScrollArea className="w-full" orientation="horizontal">
              <TabsList className="inline-flex h-8 sm:h-9 w-max gap-0.5 sm:gap-1 bg-muted/50 p-0.5 sm:p-1">
                <TabsTrigger value="overview" className="px-2 sm:px-3 text-[11px] sm:text-sm whitespace-nowrap h-7 sm:h-auto" data-testid="tab-overview">Обзор</TabsTrigger>
                <TabsTrigger value="history" className="px-2 sm:px-3 text-[11px] sm:text-sm whitespace-nowrap h-7 sm:h-auto" data-testid="tab-history">История</TabsTrigger>
                <TabsTrigger value="analytics" className="px-2 sm:px-3 text-[11px] sm:text-sm whitespace-nowrap h-7 sm:h-auto" data-testid="tab-analytics">Аналитика</TabsTrigger>
                <TabsTrigger value="triggers" className="px-2 sm:px-3 text-[11px] sm:text-sm whitespace-nowrap h-7 sm:h-auto" data-testid="tab-triggers">Триггеры</TabsTrigger>
                <TabsTrigger value="processes" className="px-2 sm:px-3 text-[11px] sm:text-sm whitespace-nowrap h-7 sm:h-auto" data-testid="tab-processes">Процессы</TabsTrigger>
                <TabsTrigger value="docker" className="px-2 sm:px-3 text-[11px] sm:text-sm whitespace-nowrap h-7 sm:h-auto" data-testid="tab-docker">Docker</TabsTrigger>
                <TabsTrigger value="services" className="px-2 sm:px-3 text-[11px] sm:text-sm whitespace-nowrap h-7 sm:h-auto" data-testid="tab-services">Сервисы</TabsTrigger>
                <TabsTrigger value="cron" className="px-2 sm:px-3 text-[11px] sm:text-sm whitespace-nowrap h-7 sm:h-auto" data-testid="tab-cron">Cron</TabsTrigger>
                <TabsTrigger value="system" className="px-2 sm:px-3 text-[11px] sm:text-sm whitespace-nowrap h-7 sm:h-auto" data-testid="tab-system">Система</TabsTrigger>
                <TabsTrigger value="settings" className="px-2 sm:px-3 text-[11px] sm:text-sm whitespace-nowrap h-7 sm:h-auto" data-testid="tab-settings">Настройки</TabsTrigger>
              </TabsList>
            </ScrollArea>
          </div>
          
          <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-3 sm:py-4">

          <TabsContent value="overview" className="space-y-4 mt-0">
            {server.latestMetric ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Cpu className="w-4 h-4" />
                      CPU
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold" data-testid="text-cpu-usage">{server.latestMetric.cpuUsage}%</div>
                    <p className="text-xs text-muted-foreground">
                      Ядер: {server.latestMetric.cpuCores} | Load: {server.latestMetric.loadAverage}
                    </p>
                  </CardContent>
                </Card>

                {server.latestMetric.cpuTemperature !== undefined && server.latestMetric.cpuTemperature !== null && (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <Thermometer className="w-4 h-4" />
                        Температура CPU
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="flex items-center gap-2">
                        <div className="text-2xl font-bold" data-testid="text-cpu-temp">{server.latestMetric.cpuTemperature}°C</div>
                        {server.latestMetric.cpuTemperature >= 80 ? (
                          <Badge variant="destructive" data-testid="badge-cpu-temp-status">Критично</Badge>
                        ) : server.latestMetric.cpuTemperature >= 70 ? (
                          <Badge variant="outline" className="border-orange-500 text-orange-500" data-testid="badge-cpu-temp-status">Предупреждение</Badge>
                        ) : (
                          <Badge variant="outline" data-testid="badge-cpu-temp-status">Норма</Badge>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )}

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Activity className="w-4 h-4" />
                      RAM
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold" data-testid="text-ram-usage">
                      {Math.round((server.latestMetric.ramUsed / server.latestMetric.ramTotal) * 100)}%
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatBytes(server.latestMetric.ramUsed)} / {formatBytes(server.latestMetric.ramTotal)}
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <HardDrive className="w-4 h-4" />
                      Диск
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold" data-testid="text-disk-usage">
                      {Math.round((server.latestMetric.diskUsed / server.latestMetric.diskTotal) * 100)}%
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatBytes(server.latestMetric.diskUsed)} / {formatBytes(server.latestMetric.diskTotal)}
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Network className="w-4 h-4" />
                      Сеть
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="text-sm">
                      <div className="flex justify-between">
                        <span>↓ RX:</span>
                        <span className="font-semibold">{formatBytes(server.latestMetric.networkRx)}/s</span>
                      </div>
                      <div className="flex justify-between">
                        <span>↑ TX:</span>
                        <span className="font-semibold">{formatBytes(server.latestMetric.networkTx)}/s</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {server.latestMetric.diskReadBytes !== undefined && server.latestMetric.diskReadBytes !== null && 
                 server.latestMetric.diskWriteBytes !== undefined && server.latestMetric.diskWriteBytes !== null && (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <HardDrive className="w-4 h-4" />
                        Диск I/O
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-sm">
                        <div className="flex justify-between">
                          <span>↓ Read:</span>
                          <span className="font-semibold" data-testid="text-disk-read">{formatBytes(server.latestMetric.diskReadBytes)}/s</span>
                        </div>
                        <div className="flex justify-between">
                          <span>↑ Write:</span>
                          <span className="font-semibold" data-testid="text-disk-write">{formatBytes(server.latestMetric.diskWriteBytes)}/s</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {server.latestMetric.dockerContainersTotal > 0 && (
                  <Card className="col-span-1 sm:col-span-2 lg:col-span-3">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <Container className="w-4 h-4" />
                        Docker
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="grid grid-cols-3 gap-2 sm:gap-4 text-center">
                        <div>
                          <div className="text-2xl font-bold text-green-600 dark:text-green-400" data-testid="text-docker-running">
                            {server.latestMetric.dockerContainersRunning}
                          </div>
                          <p className="text-xs text-muted-foreground">Запущено</p>
                        </div>
                        <div>
                          <div className="text-2xl font-bold text-gray-600 dark:text-gray-400" data-testid="text-docker-stopped">
                            {server.latestMetric.dockerContainersStopped}
                          </div>
                          <p className="text-xs text-muted-foreground">Остановлено</p>
                        </div>
                        <div>
                          <div className="text-2xl font-bold" data-testid="text-docker-total">
                            {server.latestMetric.dockerContainersTotal}
                          </div>
                          <p className="text-xs text-muted-foreground">Всего</p>
                        </div>
                      </div>
                      {server.latestMetric.dockerContainersRunning > 0 && (
                        <div className="mt-4 pt-4 border-t grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <p className="text-xs text-muted-foreground mb-1">CPU использование</p>
                            <div className="text-lg font-semibold" data-testid="text-docker-cpu">
                              {server.latestMetric.dockerCpuUsageTotal.toFixed(1)}%
                            </div>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground mb-1">RAM использование</p>
                            <div className="text-lg font-semibold" data-testid="text-docker-ram">
                              {formatBytes(server.latestMetric.dockerRamUsageTotal)}
                            </div>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}
              </div>
            ) : (
              <p className="text-center text-muted-foreground">Нет данных</p>
            )}
          </TabsContent>

          <TabsContent value="history" className="space-y-3 sm:space-y-4 mt-0">
            <div className="flex flex-col gap-3 sm:gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <span className="text-xs sm:text-sm text-muted-foreground shrink-0">Период:</span>
                <div className="flex gap-1 flex-wrap">
                  <Button 
                    size="sm" 
                    variant={timeRange === "1h" ? "default" : "outline"} 
                    onClick={() => { setTimeRange("1h"); setZoomDomain(null); }} 
                    disabled={timeRange === "custom"}
                    className="h-7 sm:h-8 text-xs sm:text-sm px-2 sm:px-3"
                    data-testid="button-time-1h"
                  >
                    1ч
                  </Button>
                  <Button 
                    size="sm" 
                    variant={timeRange === "6h" ? "default" : "outline"} 
                    onClick={() => { setTimeRange("6h"); setZoomDomain(null); }} 
                    disabled={timeRange === "custom"}
                    className="h-7 sm:h-8 text-xs sm:text-sm px-2 sm:px-3"
                    data-testid="button-time-6h"
                  >
                    6ч
                  </Button>
                  <Button 
                    size="sm" 
                    variant={timeRange === "24h" ? "default" : "outline"} 
                    onClick={() => { setTimeRange("24h"); setZoomDomain(null); }} 
                    disabled={timeRange === "custom"}
                    className="h-7 sm:h-8 text-xs sm:text-sm px-2 sm:px-3"
                    data-testid="button-time-24h"
                  >
                    24ч
                  </Button>
                  <Button 
                    size="sm" 
                    variant={timeRange === "7d" ? "default" : "outline"} 
                    onClick={() => { setTimeRange("7d"); setZoomDomain(null); }} 
                    disabled={timeRange === "custom"}
                    className="h-7 sm:h-8 text-xs sm:text-sm px-2 sm:px-3"
                    data-testid="button-time-7d"
                  >
                    7д
                  </Button>
                  <Button 
                    size="sm" 
                    variant={timeRange === "30d" ? "default" : "outline"} 
                    onClick={() => { setTimeRange("30d"); setZoomDomain(null); }} 
                    disabled={timeRange === "custom"}
                    className="h-7 sm:h-8 text-xs sm:text-sm px-2 sm:px-3"
                    data-testid="button-time-30d"
                  >
                    30д
                  </Button>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button size="sm" variant={timeRange === "custom" ? "default" : "outline"} className="h-7 sm:h-8 text-xs sm:text-sm px-2 sm:px-3" data-testid="button-time-custom">
                        <CalendarIcon className="w-3 h-3 sm:w-4 sm:h-4 sm:mr-2" />
                        <span className="hidden sm:inline">Custom</span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start" data-testid="picker-date-range">
                      <div className="p-4 space-y-4">
                        <div className="space-y-2">
                          <Label>От:</Label>
                          <Calendar
                            mode="single"
                            selected={customDateRange.from}
                            onSelect={(date) => setCustomDateRange(prev => ({ ...prev, from: date }))}
                            disabled={(date) => date > new Date()}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>До:</Label>
                          <Calendar
                            mode="single"
                            selected={customDateRange.to}
                            onSelect={(date) => setCustomDateRange(prev => ({ ...prev, to: date }))}
                            disabled={(date) => date > new Date() || (customDateRange.from ? date < customDateRange.from : false)}
                          />
                        </div>
                        <Button 
                          size="sm" 
                          className="w-full"
                          onClick={() => {
                            if (customDateRange.from && customDateRange.to) {
                              setTimeRange("custom");
                              setZoomDomain(null);
                            }
                          }}
                          disabled={!customDateRange.from || !customDateRange.to}
                        >
                          Применить
                        </Button>
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <span className="text-xs sm:text-sm text-muted-foreground shrink-0">Серверы:</span>
                <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button size="sm" variant="outline" className="h-7 sm:h-8 text-xs sm:text-sm" data-testid="selector-compare-servers">
                        Выбрать ({selectedServerIds.length})
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-64 p-0" align="start">
                      <Command>
                        <CommandInput placeholder="Поиск серверов..." />
                        <CommandList>
                          <CommandEmpty>Серверы не найдены</CommandEmpty>
                          <CommandGroup>
                            {allServers.map((s) => (
                              <CommandItem
                                key={s.id}
                                onSelect={() => {
                                  setSelectedServerIds(prev => 
                                    prev.includes(s.id) 
                                      ? prev.filter(id => id !== s.id)
                                      : [...prev, s.id]
                                  );
                                }}
                              >
                                <Checkbox 
                                  checked={selectedServerIds.includes(s.id)}
                                  className="mr-2"
                                />
                                {s.name}
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                  
                  <div className="flex gap-1 flex-wrap flex-1 min-w-0">
                    {selectedServerIds.slice(0, 3).map(serverId => {
                      const srv = allServers.find(s => s.id === serverId);
                      return srv ? (
                        <Badge key={serverId} variant="secondary" className="text-xs max-w-[100px] sm:max-w-[120px]">
                          <span className="truncate">{srv.name}</span>
                          <button
                            type="button"
                            className="ml-1 hover:text-destructive inline-flex shrink-0"
                            onClick={() => setSelectedServerIds(prev => prev.filter(id => id !== serverId))}
                            aria-label={`Удалить сервер ${srv.name} из выбора`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </Badge>
                      ) : null;
                    })}
                    {selectedServerIds.length > 3 && (
                      <Badge variant="outline" className="text-xs">+{selectedServerIds.length - 3}</Badge>
                    )}
                  </div>

                  {selectedServerIds.length > 1 && (
                    <Button 
                      size="sm" 
                      variant="ghost"
                      className="h-7 sm:h-8 text-xs sm:text-sm px-2"
                      onClick={() => setSelectedServerIds([server.id])}
                    >
                      <X className="w-3 h-3 sm:mr-1" />
                      <span className="hidden sm:inline">Очистить</span>
                    </Button>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <span className="text-xs sm:text-sm text-muted-foreground shrink-0">Метрики:</span>
                <div className="flex gap-2 sm:gap-3 flex-wrap">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <Checkbox 
                      checked={enabledMetrics.cpu}
                      onCheckedChange={(checked) => setEnabledMetrics(prev => ({ ...prev, cpu: !!checked }))}
                      className="h-3.5 w-3.5 sm:h-4 sm:w-4"
                      data-testid="toggle-metric-cpu"
                    />
                    <span className="text-xs sm:text-sm">CPU</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <Checkbox 
                      checked={enabledMetrics.ram}
                      onCheckedChange={(checked) => setEnabledMetrics(prev => ({ ...prev, ram: !!checked }))}
                      className="h-3.5 w-3.5 sm:h-4 sm:w-4"
                      data-testid="toggle-metric-ram"
                    />
                    <span className="text-xs sm:text-sm">RAM</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <Checkbox 
                      checked={enabledMetrics.disk}
                      onCheckedChange={(checked) => setEnabledMetrics(prev => ({ ...prev, disk: !!checked }))}
                      className="h-3.5 w-3.5 sm:h-4 sm:w-4"
                      data-testid="toggle-metric-disk"
                    />
                    <span className="text-xs sm:text-sm">Disk</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <Checkbox 
                      checked={enabledMetrics.networkRx}
                      onCheckedChange={(checked) => setEnabledMetrics(prev => ({ ...prev, networkRx: !!checked }))}
                      className="h-3.5 w-3.5 sm:h-4 sm:w-4"
                      data-testid="toggle-metric-networkrx"
                    />
                    <span className="text-xs sm:text-sm">RX</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <Checkbox 
                      checked={enabledMetrics.networkTx}
                      onCheckedChange={(checked) => setEnabledMetrics(prev => ({ ...prev, networkTx: !!checked }))}
                      className="h-3.5 w-3.5 sm:h-4 sm:w-4"
                      data-testid="toggle-metric-networktx"
                    />
                    <span className="text-xs sm:text-sm">TX</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <Checkbox 
                      checked={enabledMetrics.diskRead}
                      onCheckedChange={(checked) => setEnabledMetrics(prev => ({ ...prev, diskRead: !!checked }))}
                      className="h-3.5 w-3.5 sm:h-4 sm:w-4"
                      data-testid="checkbox-disk-read"
                    />
                    <span className="text-xs sm:text-sm">Read</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <Checkbox 
                      checked={enabledMetrics.diskWrite}
                      onCheckedChange={(checked) => setEnabledMetrics(prev => ({ ...prev, diskWrite: !!checked }))}
                      className="h-3.5 w-3.5 sm:h-4 sm:w-4"
                      data-testid="checkbox-disk-write"
                    />
                    <span className="text-xs sm:text-sm">Write</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <Checkbox 
                      checked={enabledMetrics.cpuTemp}
                      onCheckedChange={(checked) => setEnabledMetrics(prev => ({ ...prev, cpuTemp: !!checked }))}
                      className="h-3.5 w-3.5 sm:h-4 sm:w-4"
                      data-testid="checkbox-cpu-temp"
                    />
                    <span className="text-xs sm:text-sm">Temp</span>
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {zoomDomain && (
                  <Button size="sm" variant="outline" onClick={resetZoom} className="h-7 sm:h-8 text-xs sm:text-sm" data-testid="button-reset-zoom">
                    <ZoomOut className="w-3 h-3 sm:w-4 sm:h-4 sm:mr-2" />
                    <span className="hidden sm:inline">Сбросить zoom</span>
                  </Button>
                )}
                <Button 
                  size="sm" 
                  variant="outline" 
                  onClick={exportToCSV}
                  disabled={isLoadingMultiMetrics || chartData.length === 0}
                  className="h-7 sm:h-8 text-xs sm:text-sm"
                  data-testid="button-export-csv"
                >
                  <Download className="w-3 h-3 sm:w-4 sm:h-4 sm:mr-2" />
                  <span className="hidden sm:inline">Экспорт CSV</span>
                </Button>
              </div>
            </div>

            {isLoadingMultiMetrics ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            ) : chartData.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Метрики</CardTitle>
                </CardHeader>
                <CardContent className="h-96">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart 
                      data={chartData}
                      onMouseDown={(e) => e && setRefAreaLeft(e.activeLabel || null)}
                      onMouseMove={(e) => refAreaLeft && e && setRefAreaRight(e.activeLabel || null)}
                      onMouseUp={handleZoom}
                    >
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis 
                        dataKey="time" 
                        domain={zoomDomain ? [zoomDomain.left || 'dataMin', zoomDomain.right || 'dataMax'] : ['dataMin', 'dataMax']}
                      />
                      {isPercentMetricEnabled && (
                        <YAxis yAxisId="percent" domain={[0, 100]} label={{ value: '%', position: 'insideLeft' }} />
                      )}
                      {isNetworkMetricEnabled && (
                        <YAxis yAxisId="network" orientation="right" label={{ value: 'MB/s', position: 'insideRight' }} />
                      )}
                      {isTempMetricEnabled && (
                        <YAxis yAxisId="temperature" orientation="right" label={{ value: '°C', position: 'insideRight' }} />
                      )}
                      <RechartsTooltip />
                      <Legend />
                      {getChartLines().map(line => {
                        const isNetworkMetric = line.key?.includes('rx') || line.key?.includes('tx') || line.key?.includes('diskRead') || line.key?.includes('diskWrite');
                        const isTempMetric = line.key?.includes('cpuTemp');
                        const yAxisId = isTempMetric ? 'temperature' : (isNetworkMetric ? 'network' : 'percent');
                        return { ...line, props: { ...line.props, yAxisId } };
                      })}
                      {refAreaLeft && refAreaRight && (
                        <ReferenceArea
                          yAxisId={isPercentMetricEnabled ? "percent" : (isTempMetricEnabled ? "temperature" : "network")}
                          x1={refAreaLeft}
                          x2={refAreaRight}
                          strokeOpacity={0.3}
                          fill="hsl(var(--primary))"
                          fillOpacity={0.3}
                        />
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            ) : (
              <p className="text-center text-muted-foreground">Нет исторических данных</p>
            )}
          </TabsContent>

          <TabsContent value="analytics" className="space-y-4 mt-0">
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm">Uptime</CardTitle>
                    <Select value={uptimePeriod} onValueChange={(value: "7d" | "30d") => setUptimePeriod(value)}>
                      <SelectTrigger className="w-32" data-testid="select-uptime-period">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="7d">7 дней</SelectItem>
                        <SelectItem value="30d">30 дней</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </CardHeader>
                <CardContent>
                  {uptime ? (
                    <div className="flex flex-col items-center gap-2">
                      <div className="text-4xl font-bold" data-testid="text-uptime-value">
                        {uptime.uptime.toFixed(1)}%
                      </div>
                      <p className="text-sm text-muted-foreground">
                        За последние {uptimePeriod === "7d" ? "7 дней" : "30 дней"}
                      </p>
                      <Badge 
                        variant={uptime.uptime >= 99 ? "default" : uptime.uptime >= 95 ? "secondary" : "destructive"}
                        data-testid="badge-uptime-status"
                      >
                        {uptime.uptime >= 99 ? "Отлично" : uptime.uptime >= 95 ? "Хорошо" : "Требует внимания"}
                      </Badge>
                    </div>
                  ) : (
                    <p className="text-center text-muted-foreground">Загрузка...</p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm">Агрегаты метрик</CardTitle>
                    <Select value={aggregatesPeriod} onValueChange={(value: "1h" | "6h" | "24h" | "7d" | "30d") => setAggregatesPeriod(value)}>
                      <SelectTrigger className="w-32" data-testid="select-aggregates-period">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1h">1 час</SelectItem>
                        <SelectItem value="6h">6 часов</SelectItem>
                        <SelectItem value="24h">24 часа</SelectItem>
                        <SelectItem value="7d">7 дней</SelectItem>
                        <SelectItem value="30d">30 дней</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </CardHeader>
                <CardContent>
                  {aggregates ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                      <Card>
                        <CardHeader className="pb-3">
                          <CardTitle className="text-sm flex items-center gap-2">
                            <Cpu className="w-4 h-4" />
                            CPU
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-2">
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Min:</span>
                            <span className="font-semibold" data-testid="text-cpu-min">{aggregates.cpu.min}%</span>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Max:</span>
                            <span className="font-semibold" data-testid="text-cpu-max">{aggregates.cpu.max}%</span>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Avg:</span>
                            <span className="font-semibold" data-testid="text-cpu-avg">{aggregates.cpu.avg}%</span>
                          </div>
                        </CardContent>
                      </Card>

                      <Card>
                        <CardHeader className="pb-3">
                          <CardTitle className="text-sm flex items-center gap-2">
                            <Activity className="w-4 h-4" />
                            RAM
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-2">
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Min:</span>
                            <span className="font-semibold" data-testid="text-ram-min">{aggregates.ram.min}%</span>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Max:</span>
                            <span className="font-semibold" data-testid="text-ram-max">{aggregates.ram.max}%</span>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Avg:</span>
                            <span className="font-semibold" data-testid="text-ram-avg">{aggregates.ram.avg}%</span>
                          </div>
                        </CardContent>
                      </Card>

                      <Card>
                        <CardHeader className="pb-3">
                          <CardTitle className="text-sm flex items-center gap-2">
                            <HardDrive className="w-4 h-4" />
                            Диск
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-2">
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Min:</span>
                            <span className="font-semibold" data-testid="text-disk-min">{aggregates.disk.min}%</span>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Max:</span>
                            <span className="font-semibold" data-testid="text-disk-max">{aggregates.disk.max}%</span>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Avg:</span>
                            <span className="font-semibold" data-testid="text-disk-avg">{aggregates.disk.avg}%</span>
                          </div>
                        </CardContent>
                      </Card>
                    </div>
                  ) : (
                    <p className="text-center text-muted-foreground">Загрузка...</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="triggers" className="space-y-4 mt-0">
            <Card>
              <CardHeader><CardTitle className="text-sm">Создать триггер</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="trigger-name">Название</Label>
                    <Input id="trigger-name" value={triggerName} onChange={(e) => setTriggerName(e.target.value)} placeholder="Высокая загрузка CPU" data-testid="input-trigger-name" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="metric-type">Метрика</Label>
                    <select id="metric-type" className="w-full rounded-md border border-input bg-background px-3 py-2" value={metricType} onChange={(e) => setMetricType(e.target.value)} data-testid="select-metric-type">
                      <option value="cpu">CPU</option>
                      <option value="ram">RAM</option>
                      <option value="disk">Диск</option>
                      <option value="network_rx">Сеть RX (входящий)</option>
                      <option value="network_tx">Сеть TX (исходящий)</option>
                      <option value="disk_io_read">Диск I/O (чтение)</option>
                      <option value="disk_io_write">Диск I/O (запись)</option>
                      <option value="process">Процесс</option>
                      <option value="docker">Docker Container</option>
                    </select>
                  </div>
                  {metricType === "process" ? (
                    <div className="space-y-2">
                      <Label htmlFor="process-name">Имя процесса</Label>
                      <Input id="process-name" value={processName} onChange={(e) => setProcessName(e.target.value)} placeholder="nginx" data-testid="input-process-name" />
                    </div>
                  ) : metricType === "docker" ? (
                    <div className="space-y-2">
                      <Label htmlFor="docker-container-id">Docker Container ID</Label>
                      <Input id="docker-container-id" value={dockerContainerId} onChange={(e) => setDockerContainerId(e.target.value)} placeholder="container_name or ID" data-testid="input-docker-container-id" />
                    </div>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <Label htmlFor="condition">Условие</Label>
                        <select id="condition" className="w-full rounded-md border border-input bg-background px-3 py-2" value={condition} onChange={(e) => setCondition(e.target.value)} data-testid="select-condition">
                          <option value=">">&gt;</option>
                          <option value=">=">&gt;=</option>
                          <option value="<">&lt;</option>
                          <option value="<=">&lt;=</option>
                          <option value="=">=</option>
                        </select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="threshold">
                          Порог ({["network_rx", "network_tx", "disk_io_read", "disk_io_write"].includes(metricType) ? "MB" : "%"})
                        </Label>
                        <Input id="threshold" type="number" value={threshold} onChange={(e) => setThreshold(parseInt(e.target.value))} data-testid="input-threshold" />
                      </div>
                    </>
                  )}
                  <div className="space-y-2 col-span-2">
                    <Label htmlFor="escalation-interval">Повторять каждые N минут (0 = отключено)</Label>
                    <Input 
                      id="escalation-interval" 
                      type="number" 
                      min="0"
                      value={escalationInterval} 
                      onChange={(e) => setEscalationInterval(parseInt(e.target.value) || 0)} 
                      placeholder="0"
                      data-testid="input-escalation-interval" 
                    />
                  </div>
                  <div className="space-y-2 col-span-2">
                    <Label htmlFor="schedule-type">Расписание</Label>
                    <select 
                      id="schedule-type" 
                      className="w-full rounded-md border border-input bg-background px-3 py-2" 
                      value={scheduleType} 
                      onChange={(e) => setScheduleType(e.target.value as any)}
                      data-testid="select-schedule-type"
                    >
                      <option value="always">Всегда</option>
                      <option value="working">Рабочие часы (9-18)</option>
                      <option value="night">Только ночью (22-6)</option>
                      <option value="weekend">Выходные</option>
                      <option value="custom">Custom</option>
                    </select>
                  </div>
                  {scheduleType === "custom" && (
                    <>
                      <div className="space-y-2">
                        <Label htmlFor="schedule-start">Начало</Label>
                        <Input 
                          id="schedule-start" 
                          type="time" 
                          value={customScheduleStart} 
                          onChange={(e) => setCustomScheduleStart(e.target.value)}
                          data-testid="input-schedule-start"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="schedule-end">Конец</Label>
                        <Input 
                          id="schedule-end" 
                          type="time" 
                          value={customScheduleEnd} 
                          onChange={(e) => setCustomScheduleEnd(e.target.value)}
                          data-testid="input-schedule-end"
                        />
                      </div>
                      <div className="space-y-2 col-span-2">
                        <Label>Дни недели</Label>
                        <div className="flex gap-2 flex-wrap">
                          {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((day, index) => (
                            <label key={index} className="flex items-center gap-1 cursor-pointer">
                              <Checkbox 
                                checked={customScheduleDays.includes(index)}
                                onCheckedChange={(checked) => {
                                  if (checked) {
                                    setCustomScheduleDays([...customScheduleDays, index].sort());
                                  } else {
                                    setCustomScheduleDays(customScheduleDays.filter(d => d !== index));
                                  }
                                }}
                                data-testid={`checkbox-day-${index}`}
                              />
                              <span className="text-sm">{day}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </div>
                <div className="space-y-3 pt-4 border-t">
                  <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                      <Label htmlFor="telegram-enabled" className="flex items-center gap-2">
                        <Send className="w-4 h-4" />
                        Telegram уведомления
                      </Label>
                      {telegramStatusLoading ? (
                        <Skeleton className="h-4 w-32" />
                      ) : telegramStatus ? (
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge 
                            variant={telegramStatus.configured && telegramStatus.botTokenValid ? "default" : "secondary"}
                            data-testid="badge-telegram-status"
                          >
                            {telegramStatus.configured && telegramStatus.botTokenValid ? "Настроен" : "Не настроен"}
                          </Badge>
                          {telegramStatus.botUsername && (
                            <span className="text-xs text-muted-foreground" data-testid="text-telegram-bot-username">
                              @{telegramStatus.botUsername}
                            </span>
                          )}
                          {telegramStatus.tokenError && (
                            <span className="text-xs text-destructive">
                              {telegramStatus.tokenError}
                            </span>
                          )}
                        </div>
                      ) : null}
                    </div>
                    <Switch id="telegram-enabled" checked={telegramEnabled} onCheckedChange={setTelegramEnabled} data-testid="switch-telegram" />
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => testTelegramMutation.mutate()}
                    disabled={!telegramStatus?.configured || !telegramStatus?.botTokenValid || testTelegramMutation.isPending}
                    data-testid="button-test-telegram"
                  >
                    {testTelegramMutation.isPending ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Проверка...
                      </>
                    ) : (
                      <>
                        <Send className="mr-2 h-4 w-4" />
                        Тест Telegram
                      </>
                    )}
                  </Button>
                </div>
                <div className="flex items-center justify-between pt-2">
                  <div className="space-y-0.5">
                    <Label htmlFor="recovery-notification">Уведомлять о восстановлении</Label>
                  </div>
                  <Switch id="recovery-notification" checked={recoveryNotification} onCheckedChange={setRecoveryNotification} data-testid="switch-recovery-notification" />
                </div>
                <Button
                  onClick={() => {
                    let scheduleJson = null;
                    if (scheduleType === "always") {
                      scheduleJson = JSON.stringify({ type: "always" });
                    } else if (scheduleType === "working") {
                      scheduleJson = JSON.stringify({ type: "working", start: "09:00", end: "18:00", days: [0, 1, 2, 3, 4] });
                    } else if (scheduleType === "night") {
                      scheduleJson = JSON.stringify({ type: "night", start: "22:00", end: "06:00", days: [0, 1, 2, 3, 4, 5, 6] });
                    } else if (scheduleType === "weekend") {
                      scheduleJson = JSON.stringify({ type: "weekend", days: [5, 6] });
                    } else if (scheduleType === "custom") {
                      scheduleJson = JSON.stringify({ type: "custom", start: customScheduleStart, end: customScheduleEnd, days: customScheduleDays });
                    }
                    
                    createTriggerMutation.mutate({
                      serverId: server.id,
                      name: triggerName,
                      metricType,
                      condition,
                      threshold,
                      duration: 0,
                      telegramEnabled,
                      escalationInterval,
                      schedule: scheduleJson,
                      recoveryNotification,
                      processName: metricType === "process" ? processName : null,
                      dockerContainerId: metricType === "docker" ? dockerContainerId : null,
                    });
                  }}
                  disabled={!triggerName || (metricType === "process" && !processName) || (metricType === "docker" && !dockerContainerId) || createTriggerMutation.isPending}
                  className="w-full"
                  data-testid="button-create-trigger"
                >
                  {createTriggerMutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Создание...
                    </>
                  ) : (
                    'Создать триггер'
                  )}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-sm">Активные триггеры</CardTitle></CardHeader>
              <CardContent>
                <ScrollArea className="h-64">
                  {triggers.length > 0 ? (
                    <div className="space-y-2">
                      {triggers.map((trigger) => (
                        <Card key={trigger.id}>
                          <CardContent className="p-4 flex items-center justify-between">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-medium" data-testid={`text-trigger-name-${trigger.id}`}>{trigger.name}</p>
                                {trigger.telegramEnabled && <Send className="w-3 h-3 text-primary" />}
                                {trigger.escalationInterval && trigger.escalationInterval > 0 && (
                                  <Badge variant="secondary" className="text-xs" data-testid={`badge-escalation-${trigger.id}`}>
                                    Повтор каждые {trigger.escalationInterval} мин
                                  </Badge>
                                )}
                              </div>
                              <p className="text-sm text-muted-foreground">
                                {trigger.metricType === "process" 
                                  ? `Процесс: ${trigger.processName || "не указан"}` 
                                  : trigger.metricType === "docker"
                                  ? `Docker Container: ${trigger.dockerContainerId || "не указан"}`
                                  : ["network_rx", "network_tx", "disk_io_read", "disk_io_write"].includes(trigger.metricType)
                                  ? `${trigger.metricType.toUpperCase()} ${trigger.condition} ${trigger.threshold} MB`
                                  : `${trigger.metricType.toUpperCase()} ${trigger.condition} ${trigger.threshold}%`}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <Switch
                                checked={trigger.enabled}
                                onCheckedChange={(checked) => toggleTriggerMutation.mutate({ id: trigger.id, enabled: checked ? 1 : 0 })}
                                disabled={toggleTriggerMutation.isPending}
                                data-testid={`switch-trigger-${trigger.id}`}
                              />
                              <Button variant="ghost" size="sm" onClick={() => deleteTriggerMutation.mutate(trigger.id)} disabled={deleteTriggerMutation.isPending} data-testid={`button-delete-trigger-${trigger.id}`} aria-label="Удалить триггер">
                                {deleteTriggerMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                              </Button>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  ) : (
                    <p className="text-center text-muted-foreground py-8">Нет триггеров</p>
                  )}
                </ScrollArea>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="settings" className="space-y-4 mt-0">
            <Card>
              <CardHeader><CardTitle className="text-sm">Настройки сервера</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="edit-name">Название</Label>
                  <Input id="edit-name" value={editingServer.name} onChange={(e) => setEditingServer({ ...editingServer, name: e.target.value })} data-testid="input-edit-server-name" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-hostname">Hostname / IP</Label>
                  <Input id="edit-hostname" value={editingServer.hostname} onChange={(e) => setEditingServer({ ...editingServer, hostname: e.target.value })} data-testid="input-edit-server-hostname" />
                </div>
                <Button
                  onClick={() => updateServerMutation.mutate(editingServer)}
                  disabled={updateServerMutation.isPending}
                  className="w-full"
                  data-testid="button-update-server"
                >
                  {updateServerMutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Сохранение...
                    </>
                  ) : (
                    'Сохранить изменения'
                  )}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-sm">Информация о сервере</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {server.internalIp && (
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Внутренний IP</p>
                      <p className="font-mono text-sm" data-testid="text-internal-ip">{server.internalIp}</p>
                    </div>
                  )}
                  {server.externalIp && (
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Внешний IP</p>
                      <p className="font-mono text-sm" data-testid="text-external-ip">{server.externalIp}</p>
                    </div>
                  )}
                  {server.osInfo && (
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">ОС</p>
                      <p className="text-sm" data-testid="text-os-info">{server.osInfo}</p>
                    </div>
                  )}
                  {(agentVersion || server.agentVersion) && (
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Версия агента</p>
                      <p className="text-sm" data-testid="text-agent-version-settings">{agentVersion || server.agentVersion}</p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-sm">API Ключ</CardTitle></CardHeader>
              <CardContent className="space-y-3 sm:space-y-4">
                <ScrollArea className="w-full" orientation="horizontal">
                  <div className="p-2 sm:p-3 bg-muted rounded-md font-mono text-[10px] sm:text-xs whitespace-nowrap select-all" data-testid="text-api-key">
                    {server.apiKey}
                  </div>
                </ScrollArea>
                <Button onClick={() => regenerateKeyMutation.mutate()} disabled={regenerateKeyMutation.isPending} variant="outline" className="w-full text-xs sm:text-sm" data-testid="button-regenerate-key">
                  {regenerateKeyMutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-3 w-3 sm:h-4 sm:w-4 animate-spin" />
                      Создание...
                    </>
                  ) : (
                    'Создать новый ключ'
                  )}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Download className="w-4 h-4" />
                  Обновление агента
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col sm:flex-row gap-3">
                  <Button
                    onClick={() => checkAgentUpdateMutation.mutate()}
                    disabled={checkAgentUpdateMutation.isPending || agentUpdateStatus === "checking" || server.status !== "online"}
                    variant="outline"
                    className="flex-1"
                    data-testid="button-check-update"
                  >
                    {checkAgentUpdateMutation.isPending || agentUpdateStatus === "checking" ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Проверка...
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-4 h-4 mr-2" />
                        Проверить обновления
                      </>
                    )}
                  </Button>
                  <Button
                    onClick={() => forceAgentUpdateMutation.mutate()}
                    disabled={
                      forceAgentUpdateMutation.isPending || 
                      server.status !== "online" ||
                      ["downloading", "installing"].includes(agentUpdateStatus)
                    }
                    variant="default"
                    className="flex-1"
                    data-testid="button-force-update"
                  >
                    {forceAgentUpdateMutation.isPending || ["downloading", "installing"].includes(agentUpdateStatus) ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Обновление...
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4 mr-2" />
                        Принудительное обновление
                      </>
                    )}
                  </Button>
                </div>

                {agentUpdateInfo && (
                  <div className="pt-4 border-t space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium">Информация об обновлении</p>
                      {agentUpdateInfo.updateAvailable ? (
                        <Badge variant="default" className="bg-blue-500/20 text-blue-600 border-blue-500/30">
                          Доступно
                        </Badge>
                      ) : (
                        <Badge variant="secondary">
                          Актуальная версия
                        </Badge>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <p className="text-xs text-muted-foreground">Текущая версия</p>
                        <p className="font-medium">{agentUpdateInfo.currentVersion || server.agentVersion || "Неизвестно"}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Новая версия</p>
                        <p className={`font-medium ${agentUpdateInfo.updateAvailable ? "text-blue-600 dark:text-blue-400" : "text-muted-foreground"}`}>
                          {agentUpdateInfo.updateAvailable && agentUpdateInfo.newVersion 
                            ? agentUpdateInfo.newVersion 
                            : "—"
                          }
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {agentUpdateStatus === "complete" && (
                  <div className="p-3 bg-green-50 dark:bg-green-950/20 rounded-md border border-green-200 dark:border-green-900">
                    <div className="flex items-center gap-2 text-green-900 dark:text-green-100">
                      <CheckCircle2 className="w-4 h-4" />
                      <p className="text-sm font-medium">Обновление завершено!</p>
                    </div>
                  </div>
                )}

                {agentUpdateStatus === "failed" && (
                  <div className="p-3 bg-red-50 dark:bg-red-950/20 rounded-md border border-red-200 dark:border-red-900">
                    <div className="flex items-center gap-2 text-red-900 dark:text-red-100">
                      <XCircle className="w-4 h-4" />
                      <p className="text-sm font-medium">Ошибка обновления</p>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Tag className="w-4 h-4" />
                  Теги
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {serverTags.length > 0 ? (
                    serverTags.map((tag) => (
                      <Badge key={tag.id} variant="secondary" className="gap-1" data-testid={`badge-tag-${tag.tag}`}>
                        {tag.tag}
                        <button
                          onClick={() => deleteTagMutation.mutate(tag.id)}
                          disabled={deleteTagMutation.isPending}
                          className="ml-1 hover:text-destructive disabled:opacity-50 disabled:cursor-not-allowed"
                          data-testid={`button-delete-tag-${tag.tag}`}
                          aria-label={`Удалить тег ${tag.tag}`}
                        >
                          {deleteTagMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <X className="w-3 h-3" />}
                        </button>
                      </Badge>
                    ))
                  ) : (
                    <p className="text-sm text-muted-foreground">Нет тегов</p>
                  )}
                </div>
                <Popover open={tagPopoverOpen} onOpenChange={setTagPopoverOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="w-full" data-testid="button-add-tag">
                      <Plus className="w-4 h-4 mr-2" />
                      Добавить тег
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-full p-0" align="start">
                    <Command>
                      <CommandInput 
                        placeholder="Введите тег..." 
                        value={newTag}
                        onValueChange={setNewTag}
                        data-testid="input-tag-create"
                      />
                      <CommandList>
                        <CommandEmpty>
                          {newTag.trim() && (
                            <div className="p-2">
                              <Button
                                variant="ghost"
                                className="w-full justify-start"
                                onClick={() => createTagMutation.mutate(newTag.trim())}
                                disabled={createTagMutation.isPending}
                                data-testid="button-create-new-tag"
                              >
                                {createTagMutation.isPending ? (
                                  <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Создание...
                                  </>
                                ) : (
                                  <>
                                    <Plus className="w-4 h-4 mr-2" />
                                    Создать "{newTag.trim()}"
                                  </>
                                )}
                              </Button>
                            </div>
                          )}
                        </CommandEmpty>
                        {allTags.length > 0 && (
                          <CommandGroup heading="Существующие теги">
                            {allTags
                              .filter(tag => !serverTags.some(st => st.tag === tag))
                              .filter(tag => tag.toLowerCase().includes(newTag.toLowerCase()))
                              .map((tag) => (
                                <CommandItem
                                  key={tag}
                                  value={tag}
                                  onSelect={() => createTagMutation.mutate(tag)}
                                  data-testid={`command-item-tag-${tag}`}
                                >
                                  {tag}
                                </CommandItem>
                              ))}
                          </CommandGroup>
                        )}
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </CardContent>
            </Card>

            <Card className="border-destructive">
              <CardHeader><CardTitle className="text-sm text-destructive">Опасная зона</CardTitle></CardHeader>
              <CardContent>
                <Button onClick={() => deleteServerMutation.mutate()} disabled={deleteServerMutation.isPending} variant="destructive" className="w-full" data-testid="button-delete-server">
                  {deleteServerMutation.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Удаление...
                    </>
                  ) : (
                    'Удалить сервер'
                  )}
                </Button>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="processes" className="space-y-4 mt-0">
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Terminal className="w-4 h-4" />
                    Все процессы сервера
                    {processesTotal > 0 && (
                      <Badge variant="secondary" className="ml-2" data-testid="badge-process-count">
                        {processesTotal}
                      </Badge>
                    )}
                  </CardTitle>
                  <Button 
                    onClick={fetchProcesses} 
                    size="sm" 
                    variant="outline"
                    disabled={processesLoading}
                    data-testid="button-refresh-processes"
                  >
                    {processesLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <RefreshCw className="w-4 h-4" />
                    )}
                    <span className="ml-1.5 hidden sm:inline">Обновить</span>
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      placeholder="Поиск по имени, PID, пользователю..."
                      value={processSearch}
                      onChange={(e) => setProcessSearch(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && fetchProcesses()}
                      className="pl-9"
                      data-testid="input-process-search"
                    />
                  </div>
                  <Select value={processStatusFilter} onValueChange={(v: typeof processStatusFilter) => setProcessStatusFilter(v)}>
                    <SelectTrigger className="w-full sm:w-44" data-testid="select-process-status-filter">
                      <SelectValue placeholder="Статус" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Все статусы</SelectItem>
                      <SelectItem value="running">Работающие</SelectItem>
                      <SelectItem value="sleeping">Спящие / Idle</SelectItem>
                      <SelectItem value="stopped">Остановленные</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button onClick={fetchProcesses} size="default" disabled={processesLoading} data-testid="button-apply-filter">
                    {processesLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Применить"}
                  </Button>
                </div>

                {(processSearch || processStatusFilter !== 'all') && !processesLoading && processes.length > 0 && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="text-filter-status">
                    <Badge variant="outline" className="font-normal">
                      Найдено: {processes.length} {processes.length === processesTotal ? '' : `из ${processesTotal}`}
                    </Badge>
                    {processSearch && (
                      <Badge variant="secondary" className="font-normal">
                        Поиск: "{processSearch}"
                      </Badge>
                    )}
                    {processStatusFilter !== 'all' && (
                      <Badge variant="secondary" className="font-normal">
                        Статус: {processStatusFilter === 'running' ? 'Работающие' : processStatusFilter === 'sleeping' ? 'Спящие' : 'Остановленные'}
                      </Badge>
                    )}
                  </div>
                )}

                {processesLoading && processes.length === 0 ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="w-6 h-6 animate-spin" />
                    <span className="ml-2 text-muted-foreground">Загрузка процессов...</span>
                  </div>
                ) : processes.length > 0 ? (
                  <>
                    <div className="border rounded-md overflow-hidden">
                      <ScrollArea className="h-[calc(100vh-420px)] sm:h-[calc(90vh-380px)] min-h-[300px] max-h-[600px] w-full" orientation="both">
                        <div className="min-w-max">
                          <Table>
                            <TableHeader className="sticky top-0 bg-background z-10">
                              <TableRow>
                                <TableHead className="min-w-[80px]">
                                  <Button 
                                    variant="ghost" 
                                    size="sm" 
                                    className="h-8 px-1 -ml-1 font-medium"
                                    onClick={() => handleProcessSort("pid")}
                                    data-testid="button-sort-pid"
                                  >
                                    PID {getSortIcon("pid")}
                                  </Button>
                                </TableHead>
                                <TableHead className="min-w-[180px]">
                                  <Button 
                                    variant="ghost" 
                                    size="sm" 
                                    className="h-8 px-1 -ml-1 font-medium"
                                    onClick={() => handleProcessSort("name")}
                                    data-testid="button-sort-name"
                                  >
                                    Имя {getSortIcon("name")}
                                  </Button>
                                </TableHead>
                                <TableHead className="min-w-[120px]">
                                  <Button 
                                    variant="ghost" 
                                    size="sm" 
                                    className="h-8 px-1 -ml-1 font-medium"
                                    onClick={() => handleProcessSort("user")}
                                    data-testid="button-sort-user"
                                  >
                                    Пользователь {getSortIcon("user")}
                                  </Button>
                                </TableHead>
                                <TableHead className="text-right min-w-[90px]">
                                  <Button 
                                    variant="ghost" 
                                    size="sm" 
                                    className="h-8 px-1 font-medium"
                                    onClick={() => handleProcessSort("cpu")}
                                    data-testid="button-sort-cpu"
                                  >
                                    CPU {getSortIcon("cpu")}
                                  </Button>
                                </TableHead>
                                <TableHead className="text-right min-w-[110px]">
                                  <Button 
                                    variant="ghost" 
                                    size="sm" 
                                    className="h-8 px-1 font-medium"
                                    onClick={() => handleProcessSort("memory")}
                                    data-testid="button-sort-memory"
                                  >
                                    RAM {getSortIcon("memory")}
                                  </Button>
                                </TableHead>
                                <TableHead className="min-w-[120px]">Статус</TableHead>
                                <TableHead className="min-w-[100px]">Действия</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {paginatedProcesses.map((proc) => (
                                <TableRow 
                                  key={proc.pid} 
                                  className="cursor-pointer hover-elevate"
                                  onClick={() => { setSelectedProcess(proc); setProcessDetailOpen(true); }}
                                  data-testid={`row-process-${proc.pid}`}
                                >
                                  <TableCell className="font-mono text-xs" data-testid={`text-pid-${proc.pid}`}>
                                    {proc.pid}
                                  </TableCell>
                                  <TableCell>
                                    <div>
                                      <p className="font-medium text-sm truncate max-w-[200px]" data-testid={`text-name-${proc.pid}`}>
                                        {proc.name}
                                      </p>
                                      <p className="text-xs text-muted-foreground truncate max-w-[200px]">
                                        {proc.command !== proc.name ? proc.command : ''}
                                      </p>
                                    </div>
                                  </TableCell>
                                  <TableCell className="text-sm text-muted-foreground" data-testid={`text-user-${proc.pid}`}>
                                    {proc.user}
                                  </TableCell>
                                  <TableCell className="text-right font-mono text-sm" data-testid={`text-cpu-${proc.pid}`}>
                                    <span className={proc.cpu > 50 ? "text-orange-500" : proc.cpu > 80 ? "text-red-500" : ""}>
                                      {proc.cpu.toFixed(1)}%
                                    </span>
                                  </TableCell>
                                  <TableCell className="text-right font-mono text-sm" data-testid={`text-memory-${proc.pid}`}>
                                    <span className={proc.memory > 50 ? "text-orange-500" : proc.memory > 80 ? "text-red-500" : ""}>
                                      {proc.memory.toFixed(1)}%
                                    </span>
                                    <span className="text-xs text-muted-foreground block">
                                      {formatBytes(proc.memoryRss)}
                                    </span>
                                  </TableCell>
                                  <TableCell>
                                    {getStatusBadge(proc.status)}
                                  </TableCell>
                                  <TableCell>
                                    <div className="flex items-center gap-1">
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        onClick={(e) => { e.stopPropagation(); setSelectedProcess(proc); setProcessDetailOpen(true); }}
                                        data-testid={`button-view-${proc.pid}`}
                                      >
                                        <Eye className="w-4 h-4" />
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="text-destructive hover:text-destructive"
                                        onClick={(e) => { e.stopPropagation(); setKillProcessPid(proc.pid); }}
                                        data-testid={`button-kill-${proc.pid}`}
                                      >
                                        <Skull className="w-4 h-4" />
                                      </Button>
                                    </div>
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      </ScrollArea>
                    </div>

                    {totalPages > 1 && (
                      <div className="flex items-center justify-between pt-2">
                        <p className="text-sm text-muted-foreground">
                          Показано {(processPage - 1) * processPageSize + 1}-{Math.min(processPage * processPageSize, processes.length)} из {processes.length}
                        </p>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setProcessPage(p => Math.max(1, p - 1))}
                            disabled={processPage === 1}
                            data-testid="button-prev-page"
                          >
                            Назад
                          </Button>
                          <span className="text-sm text-muted-foreground">
                            {processPage} / {totalPages}
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setProcessPage(p => Math.min(totalPages, p + 1))}
                            disabled={processPage === totalPages}
                            data-testid="button-next-page"
                          >
                            Вперёд
                          </Button>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-center py-12" data-testid="text-no-processes">
                    <Terminal className="w-12 h-12 mx-auto text-muted-foreground/50 mb-4" />
                    <p className="text-muted-foreground">
                      Нет данных о процессах. Нажмите "Обновить" для загрузки.
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Убедитесь, что агент подключен к серверу.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Process Detail Dialog */}
            <Dialog open={processDetailOpen} onOpenChange={setProcessDetailOpen}>
              <DialogContent className="sm:max-w-lg" data-testid="dialog-process-detail">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <Terminal className="w-5 h-5" />
                    {selectedProcess?.name}
                    <Badge variant="outline" className="ml-2">PID: {selectedProcess?.pid}</Badge>
                  </DialogTitle>
                  <DialogDescription>Подробная информация о процессе</DialogDescription>
                </DialogHeader>
                {selectedProcess && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <User className="w-3 h-3" /> Пользователь
                        </p>
                        <p className="font-medium" data-testid="detail-user">{selectedProcess.user}</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground">Статус</p>
                        {getStatusBadge(selectedProcess.status)}
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <Cpu className="w-3 h-3" /> CPU
                        </p>
                        <p className="font-medium" data-testid="detail-cpu">{selectedProcess.cpu.toFixed(2)}%</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <Activity className="w-3 h-3" /> Память (%)
                        </p>
                        <p className="font-medium" data-testid="detail-memory-percent">{selectedProcess.memory.toFixed(2)}%</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground">RSS</p>
                        <p className="font-medium" data-testid="detail-rss">{formatBytes(selectedProcess.memoryRss)}</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground">VMS</p>
                        <p className="font-medium" data-testid="detail-vms">{formatBytes(selectedProcess.memoryVms)}</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <Hash className="w-3 h-3" /> Потоки
                        </p>
                        <p className="font-medium" data-testid="detail-threads">{selectedProcess.threads}</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground">PPID</p>
                        <p className="font-medium" data-testid="detail-ppid">{selectedProcess.ppid || '-'}</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground">Nice</p>
                        <p className="font-medium" data-testid="detail-nice">{selectedProcess.nice ?? '-'}</p>
                      </div>
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground">FDs</p>
                        <p className="font-medium" data-testid="detail-fds">{selectedProcess.fds || '-'}</p>
                      </div>
                    </div>

                    {selectedProcess.started && (
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Время запуска
                        </p>
                        <p className="font-medium text-sm" data-testid="detail-started">
                          {format(new Date(selectedProcess.started), 'dd.MM.yyyy HH:mm:ss')}
                        </p>
                      </div>
                    )}

                    {selectedProcess.command && (
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground">Команда</p>
                        <pre className="p-3 bg-muted rounded-md text-xs overflow-x-auto font-mono whitespace-pre-wrap break-all max-h-32" data-testid="detail-command">
                          {selectedProcess.command}
                        </pre>
                      </div>
                    )}

                    <div className="flex gap-2 pt-2 border-t">
                      <Button
                        variant="destructive"
                        size="sm"
                        className="flex-1"
                        onClick={() => { setKillProcessPid(selectedProcess.pid); setProcessDetailOpen(false); }}
                        data-testid="button-kill-from-detail"
                      >
                        <Skull className="w-4 h-4 mr-1.5" />
                        Завершить процесс
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setProcessDetailOpen(false)}
                        data-testid="button-close-detail"
                      >
                        Закрыть
                      </Button>
                    </div>
                  </div>
                )}
              </DialogContent>
            </Dialog>

            {/* Kill Process Confirmation */}
            <AlertDialog open={killProcessPid !== null} onOpenChange={(open) => !open && setKillProcessPid(null)}>
              <AlertDialogContent data-testid="dialog-kill-confirm">
                <AlertDialogHeader>
                  <AlertDialogTitle className="flex items-center gap-2">
                    <Skull className="w-5 h-5 text-destructive" />
                    Завершить процесс?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    Вы уверены, что хотите завершить процесс с PID {killProcessPid}? 
                    Это действие может привести к потере несохранённых данных.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="flex-col sm:flex-row gap-2">
                  <AlertDialogCancel data-testid="button-cancel-kill">Отмена</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => killProcessPid && killProcess(killProcessPid, "TERM")}
                    className="bg-orange-500 hover:bg-orange-600"
                    data-testid="button-sigterm"
                  >
                    SIGTERM (мягко)
                  </AlertDialogAction>
                  <AlertDialogAction
                    onClick={() => killProcessPid && killProcess(killProcessPid, "KILL")}
                    className="bg-destructive hover:bg-destructive/90"
                    data-testid="button-sigkill"
                  >
                    SIGKILL (принудительно)
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </TabsContent>

          <TabsContent value="agent" className="space-y-4 mt-0">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Download className="w-4 h-4" />
                  Информация об агенте
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Текущая версия агента</p>
                    <p className="font-semibold" data-testid="text-agent-version">
                      {server.agentVersion || agentVersion || "Неизвестно"}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Статус подключения</p>
                    <Badge 
                      variant={server.status === "online" ? "default" : "secondary"}
                      className={server.status === "online" ? "bg-green-500/20 text-green-600 border-green-500/30" : ""}
                    >
                      {server.status === "online" ? "Подключено" : "Отключено"}
                    </Badge>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-2 border-t">
                  <Button
                    onClick={() => checkAgentUpdateMutation.mutate()}
                    disabled={checkAgentUpdateMutation.isPending || agentUpdateStatus === "checking"}
                    variant="outline"
                    className="flex-1"
                    data-testid="button-check-update"
                  >
                    {checkAgentUpdateMutation.isPending || agentUpdateStatus === "checking" ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Проверка...
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-4 h-4 mr-2" />
                        Проверить обновления
                      </>
                    )}
                  </Button>
                  <Button
                    onClick={() => forceAgentUpdateMutation.mutate()}
                    disabled={
                      forceAgentUpdateMutation.isPending || 
                      server.status !== "online" ||
                      ["downloading", "installing"].includes(agentUpdateStatus)
                    }
                    variant="default"
                    className="flex-1"
                    data-testid="button-force-update"
                  >
                    {forceAgentUpdateMutation.isPending || ["downloading", "installing"].includes(agentUpdateStatus) ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Обновление...
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4 mr-2" />
                        Принудительное обновление
                      </>
                    )}
                  </Button>
                </div>

                {agentUpdateInfo && (
                  <div className="mt-4 pt-4 border-t space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium">Информация об обновлении</p>
                      {agentUpdateInfo.updateAvailable ? (
                        <Badge variant="default" className="bg-blue-500/20 text-blue-600 border-blue-500/30">
                          Доступно
                        </Badge>
                      ) : (
                        <Badge variant="secondary">
                          Актуальная версия
                        </Badge>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <p className="text-xs text-muted-foreground">Текущая версия</p>
                        <p className="font-medium">{agentUpdateInfo.currentVersion || server.agentVersion || "Неизвестно"}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Новая версия</p>
                        <p className={`font-medium ${agentUpdateInfo.updateAvailable ? "text-blue-600 dark:text-blue-400" : "text-muted-foreground"}`}>
                          {agentUpdateInfo.updateAvailable && agentUpdateInfo.newVersion 
                            ? agentUpdateInfo.newVersion 
                            : "—"
                          }
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {agentUpdateStatus !== "idle" && (
                  <div className="mt-4 pt-4 border-t space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium">Статус обновления</p>
                      <p className="text-xs font-mono" data-testid="text-update-status">
                        {agentUpdateStatus === "checking" && "Проверка..."}
                        {agentUpdateStatus === "downloading" && "Загрузка..."}
                        {agentUpdateStatus === "installing" && "Установка..."}
                        {agentUpdateStatus === "complete" && (
                          <span className="text-green-600 dark:text-green-400 flex items-center gap-1">
                            <CheckCircle2 className="w-4 h-4" />
                            Завершено
                          </span>
                        )}
                        {agentUpdateStatus === "failed" && (
                          <span className="text-destructive flex items-center gap-1">
                            <XCircle className="w-4 h-4" />
                            Ошибка
                          </span>
                        )}
                      </p>
                    </div>
                    {["checking", "downloading", "installing"].includes(agentUpdateStatus) && (
                      <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
                        <div className="h-full bg-primary animate-pulse" style={{ 
                          width: agentUpdateStatus === "checking" ? "33%" : agentUpdateStatus === "downloading" ? "66%" : "90%" 
                        }} />
                      </div>
                    )}
                  </div>
                )}

                {server.status !== "online" && (
                  <div className="mt-4 p-3 bg-yellow-500/10 border border-yellow-500/20 rounded-md">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-yellow-600 dark:text-yellow-400 mt-0.5 shrink-0" />
                      <div className="text-sm">
                        <p className="font-medium text-yellow-600 dark:text-yellow-400">Сервер не подключен</p>
                        <p className="text-xs text-muted-foreground mt-1">
                          Для обновления агента сервер должен быть онлайн
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* 
            Docker Management Tab
            
            Testing requirements:
            - Requires a server with Docker installed and running
            - Requires the monitoring agent to be online and connected
            - All interactive elements have data-testid attributes for E2E testing
            
            Test scenarios:
            1. Container management: start, stop, restart, pause, unpause, remove
            2. Container inspection: logs, inspect details
            3. Image management: pull new images, remove images
            4. System cleanup: prune unused resources
            5. Responsive design: verify mobile/tablet/desktop layouts
            6. Error handling: test with offline agent, no Docker, permission errors
            7. Timeout handling: verify 30-second timeouts for all operations
          */}
          <TabsContent value="docker" className="space-y-4 mt-0">
            <div className="flex items-center justify-between mb-4 gap-2">
              <div className="flex gap-2">
                <Button
                  variant={dockerSubTab === "containers" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setDockerSubTab("containers")}
                  data-testid="button-docker-containers-tab"
                >
                  <Container className="w-4 h-4 md:mr-2" />
                  <span className="hidden md:inline">Контейнеры ({dockerContainers.length})</span>
                  <span className="md:hidden">({dockerContainers.length})</span>
                </Button>
                <Button
                  variant={dockerSubTab === "images" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setDockerSubTab("images")}
                  data-testid="button-docker-images-tab"
                >
                  <Layers className="w-4 h-4 md:mr-2" />
                  <span className="hidden md:inline">Образы ({dockerImages.length})</span>
                  <span className="md:hidden">({dockerImages.length})</span>
                </Button>
              </div>
              <div className="flex gap-2">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => dockerSubTab === "containers" ? fetchDockerContainers() : fetchDockerImages()}
                      disabled={dockerLoading || dockerImagesLoading}
                      data-testid="button-docker-refresh"
                    >
                      <RefreshCw className={`w-4 h-4 ${dockerLoading || dockerImagesLoading ? 'animate-spin' : ''} md:mr-2`} />
                      <span className="hidden md:inline">Обновить</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent className="md:hidden">Обновить</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={pruneDockerResources}
                      disabled={dockerPruneLoading}
                      data-testid="button-docker-prune"
                    >
                      <Trash2 className="w-4 h-4 md:mr-2" />
                      <span className="hidden md:inline">Очистка</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent className="md:hidden">Очистка</TooltipContent>
                </Tooltip>
              </div>
            </div>

            {dockerSubTab === "containers" && (
              <>
                {dockerLoading ? (
                  <Card>
                    <CardContent className="py-8">
                      <div className="flex items-center justify-center">
                        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                        <span className="ml-2 text-sm text-muted-foreground">Загрузка контейнеров...</span>
                      </div>
                    </CardContent>
                  </Card>
                ) : dockerContainers.length === 0 ? (
                  <Card>
                    <CardContent className="py-8">
                      <div className="text-center text-muted-foreground">
                        <Container className="w-8 h-8 mx-auto mb-2 opacity-50" />
                        <p className="text-sm">Контейнеры не найдены</p>
                      </div>
                    </CardContent>
                  </Card>
                ) : (
                  <>
                    {/* Mobile Card View */}
                    <div className="md:hidden space-y-3">
                      {dockerContainers.map((container) => (
                        <Card key={container.id} data-testid={`card-container-${container.id}`}>
                          <CardHeader className="pb-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex-1 min-w-0">
                                <CardTitle className="text-base font-mono truncate">
                                  {container.name?.replace(/^\//, '') || container.id.slice(0, 12)}
                                </CardTitle>
                                <p className="text-xs text-muted-foreground font-mono mt-1">
                                  {container.id.slice(0, 12)}
                                </p>
                              </div>
                              <Badge 
                                variant={
                                  container.state === "running" ? "default" : 
                                  container.state === "paused" ? "secondary" : 
                                  "outline"
                                }
                                className={
                                  container.state === "running" 
                                    ? "bg-green-500/20 text-green-600 dark:text-green-400 border-green-500/30 shrink-0" 
                                    : container.state === "paused"
                                    ? "bg-yellow-500/20 text-yellow-600 dark:text-yellow-400 border-yellow-500/30 shrink-0"
                                    : "shrink-0"
                                }
                              >
                                {container.state === "running" ? "Работает" : 
                                 container.state === "paused" ? "Пауза" : 
                                 container.state === "exited" ? "Остановлен" : container.state}
                              </Badge>
                            </div>
                          </CardHeader>
                          <CardContent className="space-y-3">
                            <div className="space-y-2 text-sm">
                              <div>
                                <span className="text-muted-foreground">Образ: </span>
                                <span className="font-mono text-xs">{container.image}</span>
                              </div>
                              {container.ports && container.ports.length > 0 && (
                                <div>
                                  <span className="text-muted-foreground">Порты: </span>
                                  <div className="flex flex-wrap gap-1 mt-1">
                                    {container.ports.slice(0, 3).map((port, idx) => (
                                      <Badge key={idx} variant="outline" className="text-xs font-mono">
                                        {port}
                                      </Badge>
                                    ))}
                                    {container.ports.length > 3 && (
                                      <Badge variant="outline" className="text-xs">+{container.ports.length - 3}</Badge>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-2 pt-2 border-t">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => fetchDockerLogs(container.id)}
                                className="flex-1"
                                data-testid={`button-logs-${container.id}`}
                              >
                                <FileText className="w-4 h-4 mr-2" />
                                Логи
                              </Button>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button size="sm" variant="outline" data-testid={`button-actions-${container.id}`}>
                                    <MoreVertical className="w-4 h-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  {container.state === "running" ? (
                                    <>
                                      <DropdownMenuItem
                                        onClick={() => dockerContainerAction(container.id, "pause")}
                                        disabled={dockerActionLoading === `${container.id}-pause`}
                                        data-testid={`menu-pause-${container.id}`}
                                      >
                                        <Pause className="w-4 h-4 mr-2" />
                                        Пауза
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() => dockerContainerAction(container.id, "stop")}
                                        disabled={dockerActionLoading === `${container.id}-stop`}
                                        data-testid={`menu-stop-${container.id}`}
                                      >
                                        <Square className="w-4 h-4 mr-2" />
                                        Остановить
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onClick={() => dockerContainerAction(container.id, "restart")}
                                        disabled={dockerActionLoading === `${container.id}-restart`}
                                        data-testid={`menu-restart-${container.id}`}
                                      >
                                        <RotateCcw className="w-4 h-4 mr-2" />
                                        Перезапустить
                                      </DropdownMenuItem>
                                    </>
                                  ) : container.state === "paused" ? (
                                    <DropdownMenuItem
                                      onClick={() => dockerContainerAction(container.id, "unpause")}
                                      disabled={dockerActionLoading === `${container.id}-unpause`}
                                      data-testid={`menu-unpause-${container.id}`}
                                    >
                                      <Play className="w-4 h-4 mr-2" />
                                      Продолжить
                                    </DropdownMenuItem>
                                  ) : (
                                    <DropdownMenuItem
                                      onClick={() => dockerContainerAction(container.id, "start")}
                                      disabled={dockerActionLoading === `${container.id}-start`}
                                      data-testid={`menu-start-${container.id}`}
                                    >
                                      <Play className="w-4 h-4 mr-2" />
                                      Запустить
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem
                                    onClick={() => fetchDockerInspect(container.id)}
                                    data-testid={`menu-inspect-${container.id}`}
                                  >
                                    <Info className="w-4 h-4 mr-2" />
                                    Детали
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onClick={() => dockerContainerAction(container.id, "remove")}
                                    disabled={dockerActionLoading === `${container.id}-remove` || container.state === "running"}
                                    className="text-destructive focus:text-destructive"
                                    data-testid={`menu-remove-${container.id}`}
                                  >
                                    <Trash2 className="w-4 h-4 mr-2" />
                                    {container.state === "running" ? "Сначала остановите" : "Удалить"}
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>

                    {/* Tablet & Desktop Table View */}
                    <Card className="hidden md:block">
                      <CardHeader className="py-3">
                        <CardTitle className="text-sm flex items-center gap-2">
                          <Container className="w-4 h-4" />
                          Docker Контейнеры
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="p-0">
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm">
                            <thead className="bg-muted/50">
                              <tr>
                                <th className="text-left px-4 py-2 font-medium">Имя</th>
                                <th className="text-left px-4 py-2 font-medium">Образ</th>
                                <th className="text-left px-4 py-2 font-medium">Статус</th>
                                <th className="text-left px-4 py-2 font-medium hidden lg:table-cell">Порты</th>
                                <th className="text-right px-4 py-2 font-medium">Действия</th>
                              </tr>
                            </thead>
                            <tbody>
                              {dockerContainers.map((container) => (
                                <tr key={container.id} className="border-t hover:bg-muted/30" data-testid={`row-container-${container.id}`}>
                                  <td className="px-4 py-2">
                                    <div className="font-mono text-xs">{container.name?.replace(/^\//, '') || container.id.slice(0, 12)}</div>
                                    <div className="text-xs text-muted-foreground">{container.id.slice(0, 12)}</div>
                                  </td>
                                  <td className="px-4 py-2">
                                    <span className="text-xs font-mono">{container.image}</span>
                                  </td>
                                  <td className="px-4 py-2">
                                    <Badge 
                                      variant={
                                        container.state === "running" ? "default" : 
                                        container.state === "paused" ? "secondary" : 
                                        "outline"
                                      }
                                      className={
                                        container.state === "running" 
                                          ? "bg-green-500/20 text-green-600 dark:text-green-400 border-green-500/30" 
                                          : container.state === "paused"
                                          ? "bg-yellow-500/20 text-yellow-600 dark:text-yellow-400 border-yellow-500/30"
                                          : ""
                                      }
                                    >
                                      {container.state === "running" ? "Работает" : 
                                       container.state === "paused" ? "Пауза" : 
                                       container.state === "exited" ? "Остановлен" : container.state}
                                    </Badge>
                                  </td>
                                  <td className="px-4 py-2 hidden lg:table-cell">
                                    <div className="flex flex-wrap gap-1">
                                      {container.ports?.slice(0, 3).map((port, idx) => (
                                        <Badge key={idx} variant="outline" className="text-xs font-mono">
                                          {port}
                                        </Badge>
                                      ))}
                                      {container.ports?.length > 3 && (
                                        <Badge variant="outline" className="text-xs">+{container.ports.length - 3}</Badge>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-4 py-2">
                                    <div className="flex items-center justify-end gap-1">
                                      {container.state === "running" ? (
                                        <>
                                          <Button
                                            size="icon"
                                            variant="ghost"
                                            onClick={() => dockerContainerAction(container.id, "pause")}
                                            disabled={dockerActionLoading === `${container.id}-pause`}
                                            title="Пауза"
                                            data-testid={`button-pause-${container.id}`}
                                          >
                                            <Pause className="w-4 h-4" />
                                          </Button>
                                          <Button
                                            size="icon"
                                            variant="ghost"
                                            onClick={() => dockerContainerAction(container.id, "stop")}
                                            disabled={dockerActionLoading === `${container.id}-stop`}
                                            title="Остановить"
                                            data-testid={`button-stop-${container.id}`}
                                          >
                                            <Square className="w-4 h-4" />
                                          </Button>
                                          <Button
                                            size="icon"
                                            variant="ghost"
                                            onClick={() => dockerContainerAction(container.id, "restart")}
                                            disabled={dockerActionLoading === `${container.id}-restart`}
                                            title="Перезапустить"
                                            data-testid={`button-restart-${container.id}`}
                                          >
                                            <RotateCcw className="w-4 h-4" />
                                          </Button>
                                        </>
                                      ) : container.state === "paused" ? (
                                        <Button
                                          size="icon"
                                          variant="ghost"
                                          onClick={() => dockerContainerAction(container.id, "unpause")}
                                          disabled={dockerActionLoading === `${container.id}-unpause`}
                                          title="Продолжить"
                                          data-testid={`button-unpause-${container.id}`}
                                        >
                                          <Play className="w-4 h-4" />
                                        </Button>
                                      ) : (
                                        <Button
                                          size="icon"
                                          variant="ghost"
                                          onClick={() => dockerContainerAction(container.id, "start")}
                                          disabled={dockerActionLoading === `${container.id}-start`}
                                          title="Запустить"
                                          data-testid={`button-start-${container.id}`}
                                        >
                                          <Play className="w-4 h-4" />
                                        </Button>
                                      )}
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        onClick={() => fetchDockerLogs(container.id)}
                                        title="Логи"
                                        data-testid={`button-logs-${container.id}`}
                                      >
                                        <FileText className="w-4 h-4" />
                                      </Button>
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        onClick={() => fetchDockerInspect(container.id)}
                                        title="Детали"
                                        data-testid={`button-inspect-${container.id}`}
                                      >
                                        <Info className="w-4 h-4" />
                                      </Button>
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        className="text-destructive hover:text-destructive"
                                        onClick={() => dockerContainerAction(container.id, "remove")}
                                        disabled={dockerActionLoading === `${container.id}-remove` || container.state === "running"}
                                        title={container.state === "running" ? "Сначала остановите контейнер" : "Удалить"}
                                        data-testid={`button-remove-${container.id}`}
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </Button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </CardContent>
                    </Card>
                  </>
                )}
              </>
            )}

            {dockerSubTab === "images" && (
              <>
                <Card>
                  <CardHeader className="py-3 hidden md:block">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Layers className="w-4 h-4" />
                      Docker Образы
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="flex gap-2 mb-4">
                      <Input
                        placeholder="nginx, ubuntu, postgres..."
                        value={dockerPullImage}
                        onChange={(e) => setDockerPullImage(e.target.value)}
                        className="flex-1"
                        data-testid="input-pull-image"
                      />
                      <Input
                        placeholder="latest"
                        value={dockerPullTag}
                        onChange={(e) => setDockerPullTag(e.target.value)}
                        className="w-20 md:w-24"
                        data-testid="input-pull-tag"
                      />
                      <Button
                        onClick={pullDockerImage}
                        disabled={dockerPullLoading || !dockerPullImage.trim()}
                        size="sm"
                        data-testid="button-pull-image"
                      >
                        {dockerPullLoading ? <Loader2 className="w-4 h-4 animate-spin md:mr-2" /> : <Download className="w-4 h-4 md:mr-2" />}
                        <span className="hidden md:inline">Загрузить</span>
                      </Button>
                    </div>

                    {dockerImagesLoading ? (
                      <div className="flex items-center justify-center py-8">
                        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                        <span className="ml-2 text-sm text-muted-foreground">Загрузка образов...</span>
                      </div>
                    ) : dockerImages.length === 0 ? (
                      <div className="text-center py-8 text-muted-foreground">
                        <Layers className="w-8 h-8 mx-auto mb-2 opacity-50" />
                        <p className="text-sm">Образы не найдены</p>
                      </div>
                    ) : (
                      <>
                        {/* Mobile Card View */}
                        <div className="md:hidden space-y-3">
                          {dockerImages.map((image) => (
                            <Card key={image.id} data-testid={`card-image-${image.id}`}>
                              <CardHeader className="pb-3">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex-1 min-w-0">
                                    <CardTitle className="text-base">
                                      {image.tags?.length > 0 ? (
                                        <div className="flex flex-wrap gap-1">
                                          {image.tags.slice(0, 2).map((tag, idx) => (
                                            <Badge key={idx} variant="outline" className="text-xs font-mono">
                                              {tag}
                                            </Badge>
                                          ))}
                                          {image.tags.length > 2 && (
                                            <Badge variant="outline" className="text-xs">+{image.tags.length - 2}</Badge>
                                          )}
                                        </div>
                                      ) : (
                                        <span className="text-sm text-muted-foreground italic">&lt;none&gt;</span>
                                      )}
                                    </CardTitle>
                                    <p className="text-xs text-muted-foreground font-mono mt-2">
                                      {image.id}
                                    </p>
                                  </div>
                                </div>
                              </CardHeader>
                              <CardContent className="space-y-3">
                                <div className="space-y-2 text-sm">
                                  <div className="flex items-center justify-between">
                                    <span className="text-muted-foreground">Размер:</span>
                                    <span className="font-medium">{(image.size / 1024 / 1024).toFixed(1)} MB</span>
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <span className="text-muted-foreground">Создан:</span>
                                    <span className="text-xs">{image.created ? new Date(image.created).toLocaleDateString() : '-'}</span>
                                  </div>
                                </div>
                                <div className="pt-2 border-t">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => removeDockerImage(image.id)}
                                    disabled={dockerActionLoading === `image-${image.id}`}
                                    className="w-full text-destructive hover:text-destructive"
                                    data-testid={`button-remove-image-${image.id}`}
                                  >
                                    {dockerActionLoading === `image-${image.id}` ? (
                                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                                    ) : (
                                      <Trash2 className="w-4 h-4 mr-2" />
                                    )}
                                    Удалить образ
                                  </Button>
                                </div>
                              </CardContent>
                            </Card>
                          ))}
                        </div>

                        {/* Tablet & Desktop Table View */}
                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-sm">
                            <thead className="bg-muted/50">
                              <tr>
                                <th className="text-left px-4 py-2 font-medium">Теги</th>
                                <th className="text-left px-4 py-2 font-medium">ID</th>
                                <th className="text-left px-4 py-2 font-medium">Размер</th>
                                <th className="text-left px-4 py-2 font-medium hidden lg:table-cell">Создан</th>
                                <th className="text-right px-4 py-2 font-medium">Действия</th>
                              </tr>
                            </thead>
                            <tbody>
                              {dockerImages.map((image) => (
                                <tr key={image.id} className="border-t hover:bg-muted/30" data-testid={`row-image-${image.id}`}>
                                  <td className="px-4 py-2">
                                    <div className="flex flex-wrap gap-1">
                                      {image.tags?.length > 0 ? (
                                        image.tags.slice(0, 2).map((tag, idx) => (
                                          <Badge key={idx} variant="outline" className="text-xs font-mono">
                                            {tag}
                                          </Badge>
                                        ))
                                      ) : (
                                        <span className="text-xs text-muted-foreground italic">&lt;none&gt;</span>
                                      )}
                                      {image.tags?.length > 2 && (
                                        <Badge variant="outline" className="text-xs">+{image.tags.length - 2}</Badge>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-4 py-2">
                                    <span className="font-mono text-xs">{image.id}</span>
                                  </td>
                                  <td className="px-4 py-2">
                                    <span className="text-xs">{(image.size / 1024 / 1024).toFixed(1)} MB</span>
                                  </td>
                                  <td className="px-4 py-2 hidden lg:table-cell">
                                    <span className="text-xs text-muted-foreground">
                                      {image.created ? new Date(image.created).toLocaleDateString() : '-'}
                                    </span>
                                  </td>
                                  <td className="px-4 py-2">
                                    <div className="flex items-center justify-end">
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        className="text-destructive hover:text-destructive"
                                        onClick={() => removeDockerImage(image.id)}
                                        disabled={dockerActionLoading === `image-${image.id}`}
                                        title="Удалить образ"
                                        data-testid={`button-remove-image-${image.id}`}
                                      >
                                        {dockerActionLoading === `image-${image.id}` ? (
                                          <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : (
                                          <Trash2 className="w-4 h-4" />
                                        )}
                                      </Button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </CardContent>
                </Card>
              </>
            )}

            <Dialog open={dockerLogsOpen} onOpenChange={setDockerLogsOpen}>
              <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-4xl max-h-[80vh]">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <FileText className="w-5 h-5" />
                    Логи контейнера
                  </DialogTitle>
                </DialogHeader>
                <ScrollArea className="h-[60vh]">
                  {dockerLogsLoading ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 className="w-6 h-6 animate-spin" />
                    </div>
                  ) : (
                    <pre className="text-xs font-mono whitespace-pre-wrap bg-muted/50 p-4 rounded">
                      {dockerContainerLogs || "Логи пусты"}
                    </pre>
                  )}
                </ScrollArea>
              </DialogContent>
            </Dialog>

            <Dialog open={dockerInspectOpen} onOpenChange={setDockerInspectOpen}>
              <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-4xl max-h-[80vh]">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <Info className="w-5 h-5" />
                    Информация о контейнере
                  </DialogTitle>
                </DialogHeader>
                <ScrollArea className="h-[60vh]">
                  <pre className="text-xs font-mono whitespace-pre-wrap bg-muted/50 p-4 rounded">
                    {dockerInspectData ? JSON.stringify(dockerInspectData, null, 2) : "Загрузка..."}
                  </pre>
                </ScrollArea>
              </DialogContent>
            </Dialog>
          </TabsContent>

          <TabsContent value="services" className="space-y-4 mt-0">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 p-3 sm:p-6 pb-3 sm:pb-4">
                <CardTitle className="text-xs sm:text-sm flex items-center gap-1.5 sm:gap-2">
                  <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  systemd Сервисы
                </CardTitle>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={fetchServices}
                  disabled={servicesLoading}
                  data-testid="button-refresh-services"
                >
                  {servicesLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                </Button>
              </CardHeader>
              <CardContent className="space-y-3 sm:space-y-4 p-3 sm:p-6 pt-0">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Поиск сервисов..."
                      value={serviceSearch}
                      onChange={(e) => setServiceSearch(e.target.value)}
                      className="pl-8"
                      data-testid="input-service-search"
                    />
                  </div>
                  <Select value={serviceStatusFilter} onValueChange={(v) => setServiceStatusFilter(v as "all" | "active" | "inactive")}>
                    <SelectTrigger className="w-full sm:w-[140px]" data-testid="select-service-status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Все</SelectItem>
                      <SelectItem value="active">Активные</SelectItem>
                      <SelectItem value="inactive">Неактивные</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {servicesLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                    <span className="ml-2 text-sm text-muted-foreground">Загрузка сервисов...</span>
                  </div>
                ) : services.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <Activity className="w-8 h-8 mx-auto mb-2 opacity-50" />
                    <p className="text-sm">Сервисы не найдены</p>
                  </div>
                ) : (
                  <ScrollArea className="h-[400px]">
                    <div className="space-y-2">
                      {services
                        .filter(s => {
                          const matchesSearch = s.name.toLowerCase().includes(serviceSearch.toLowerCase()) ||
                            s.description.toLowerCase().includes(serviceSearch.toLowerCase());
                          const matchesStatus = serviceStatusFilter === "all" ||
                            (serviceStatusFilter === "active" && s.active === "active") ||
                            (serviceStatusFilter === "inactive" && s.active !== "active");
                          return matchesSearch && matchesStatus;
                        })
                        .map((service) => (
                          <div
                            key={service.name}
                            className="flex items-start sm:items-center justify-between gap-2 p-2 sm:p-3 rounded-lg border bg-card hover:bg-muted/50 transition-colors"
                            data-testid={`service-row-${service.name}`}
                          >
                            <div className="flex-1 min-w-0 overflow-hidden">
                              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                                <span className="font-medium text-xs sm:text-sm break-all">{service.name}</span>
                                <Badge variant={service.active === "active" ? "default" : "secondary"} className="text-[10px] sm:text-xs shrink-0">
                                  {service.active}
                                </Badge>
                                {service.sub && (
                                  <Badge variant="outline" className="text-[10px] sm:text-xs shrink-0">{service.sub}</Badge>
                                )}
                              </div>
                              <p className="text-[10px] sm:text-xs text-muted-foreground line-clamp-2 sm:truncate mt-0.5 sm:mt-1">{service.description}</p>
                            </div>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="shrink-0 h-7 w-7 sm:h-9 sm:w-9"
                                  disabled={serviceActionLoading === service.name}
                                  data-testid={`button-service-actions-${service.name}`}
                                >
                                  {serviceActionLoading === service.name ? (
                                    <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin" />
                                  ) : (
                                    <MoreVertical className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                                  )}
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => serviceAction(service.name, "start")} data-testid={`menu-service-start-${service.name}`}>
                                  <Play className="w-4 h-4 mr-2" />
                                  Запустить
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => serviceAction(service.name, "stop")} data-testid={`menu-service-stop-${service.name}`}>
                                  <Square className="w-4 h-4 mr-2" />
                                  Остановить
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => serviceAction(service.name, "restart")} data-testid={`menu-service-restart-${service.name}`}>
                                  <RotateCcw className="w-4 h-4 mr-2" />
                                  Перезапустить
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => serviceAction(service.name, "reload")} data-testid={`menu-service-reload-${service.name}`}>
                                  <RefreshCw className="w-4 h-4 mr-2" />
                                  Reload
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => serviceAction(service.name, "enable")} data-testid={`menu-service-enable-${service.name}`}>
                                  <CheckCircle2 className="w-4 h-4 mr-2" />
                                  Включить автозапуск
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => serviceAction(service.name, "disable")} data-testid={`menu-service-disable-${service.name}`}>
                                  <XCircle className="w-4 h-4 mr-2" />
                                  Отключить автозапуск
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => fetchServiceLogs(service.name)} data-testid={`menu-service-logs-${service.name}`}>
                                  <FileText className="w-4 h-4 mr-2" />
                                  Просмотр логов
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        ))}
                    </div>
                  </ScrollArea>
                )}
              </CardContent>
            </Card>

            <Dialog open={serviceLogsOpen} onOpenChange={setServiceLogsOpen}>
              <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-4xl max-h-[80vh]">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <FileText className="w-5 h-5" />
                    Логи сервиса: {serviceLogsName}
                  </DialogTitle>
                </DialogHeader>
                <ScrollArea className="h-[60vh]">
                  {serviceLogsLoading ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 className="w-6 h-6 animate-spin" />
                    </div>
                  ) : (
                    <pre className="text-xs font-mono whitespace-pre-wrap bg-muted/50 p-4 rounded">
                      {serviceLogs || "Логи пусты"}
                    </pre>
                  )}
                </ScrollArea>
              </DialogContent>
            </Dialog>
          </TabsContent>

          <TabsContent value="cron" className="space-y-4 mt-0">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-4">
                <CardTitle className="text-sm flex items-center gap-2">
                  <CalendarIcon className="w-4 h-4" />
                  Cron Задачи
                </CardTitle>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => setCronAddOpen(true)}
                    data-testid="button-add-cron"
                  >
                    <Plus className="w-4 h-4 mr-1" />
                    Добавить
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={fetchCronJobs}
                    disabled={cronLoading}
                    data-testid="button-refresh-cron"
                  >
                    {cronLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {cronLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                    <span className="ml-2 text-sm text-muted-foreground">Загрузка задач...</span>
                  </div>
                ) : cronJobs.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <CalendarIcon className="w-8 h-8 mx-auto mb-2 opacity-50" />
                    <p className="text-sm">Cron задачи не найдены</p>
                  </div>
                ) : (
                  <ScrollArea className="h-[400px]">
                    <div className="space-y-2">
                      {cronJobs.map((job) => (
                        <div
                          key={job.id}
                          className="flex flex-col sm:flex-row sm:items-center sm:justify-between p-3 rounded-lg border bg-card hover:bg-muted/50 transition-colors gap-2"
                          data-testid={`cron-row-${job.id}`}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Badge variant="outline" className="font-mono text-xs">{job.schedule}</Badge>
                              {job.human && (
                                <span className="text-xs text-muted-foreground">({job.human})</span>
                              )}
                            </div>
                            <p className="text-sm font-mono truncate mt-1">{job.command}</p>
                          </div>
                          <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0 flex-wrap">
                            <Switch
                              checked={job.enabled}
                              onCheckedChange={() => toggleCronJob(job.id, job.enabled)}
                              disabled={cronActionLoading === `toggle-${job.id}`}
                              data-testid={`switch-cron-${job.id}`}
                            />
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => openEditCronDialog(job)}
                              disabled={cronActionLoading === `edit-${job.id}`}
                              data-testid={`button-edit-cron-${job.id}`}
                            >
                              {cronActionLoading === `edit-${job.id}` ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Edit className="w-4 h-4" />
                              )}
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => runCronJob(job.id)}
                              disabled={cronActionLoading === `run-${job.id}`}
                              data-testid={`button-run-cron-${job.id}`}
                            >
                              {cronActionLoading === `run-${job.id}` ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Play className="w-4 h-4" />
                              )}
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              onClick={() => setDeleteCronJobId(job.id)}
                              disabled={cronActionLoading === job.id}
                              data-testid={`button-delete-cron-${job.id}`}
                            >
                              {cronActionLoading === job.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Trash2 className="w-4 h-4" />
                              )}
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                )}
              </CardContent>
            </Card>

            <Dialog open={cronAddOpen} onOpenChange={setCronAddOpen}>
              <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-lg">
                <DialogHeader>
                  <DialogTitle>Добавить Cron задачу</DialogTitle>
                  <DialogDescription>
                    Создайте новую запланированную задачу
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label>Расписание (cron формат)</Label>
                    <Input
                      placeholder="* * * * *"
                      value={cronNewSchedule}
                      onChange={(e) => setCronNewSchedule(e.target.value)}
                      className="font-mono"
                      data-testid="input-cron-schedule"
                    />
                    <div className="flex flex-wrap gap-1">
                      {[
                        { label: "Каждую минуту", value: "* * * * *" },
                        { label: "Каждый час", value: "0 * * * *" },
                        { label: "Каждый день в 00:00", value: "0 0 * * *" },
                        { label: "Каждую неделю", value: "0 0 * * 0" },
                        { label: "Каждый месяц", value: "0 0 1 * *" },
                      ].map((preset) => (
                        <Button
                          key={preset.value}
                          size="sm"
                          variant="outline"
                          className="text-xs"
                          onClick={() => setCronNewSchedule(preset.value)}
                          data-testid={`button-cron-preset-${preset.value.replace(/\s+/g, '-')}`}
                        >
                          {preset.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>Команда</Label>
                    <Input
                      placeholder="/path/to/script.sh"
                      value={cronNewCommand}
                      onChange={(e) => setCronNewCommand(e.target.value)}
                      data-testid="input-cron-command"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Комментарий (опционально)</Label>
                    <Input
                      placeholder="Описание задачи"
                      value={cronNewComment}
                      onChange={(e) => setCronNewComment(e.target.value)}
                      data-testid="input-cron-comment"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setCronAddOpen(false)} data-testid="button-cancel-cron">
                      Отмена
                    </Button>
                    <Button
                      onClick={() => addCronJob(cronNewSchedule, cronNewCommand, cronNewComment)}
                      disabled={cronActionLoading === "add" || !cronNewSchedule.trim() || !cronNewCommand.trim()}
                      data-testid="button-submit-cron"
                    >
                      {cronActionLoading === "add" ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                      Добавить
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>

            <Dialog open={editCronJobId !== null} onOpenChange={(open) => {
              if (!open) {
                setEditCronJobId(null);
                setEditCronSchedule("");
                setEditCronCommand("");
                setEditCronComment("");
              }
            }}>
              <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-lg">
                <DialogHeader>
                  <DialogTitle>Редактировать Cron задачу</DialogTitle>
                  <DialogDescription>
                    Обновите параметры запланированной задачи
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label>Расписание (cron формат)</Label>
                    <Input
                      placeholder="* * * * *"
                      value={editCronSchedule}
                      onChange={(e) => setEditCronSchedule(e.target.value)}
                      className="font-mono"
                      data-testid="input-edit-cron-schedule"
                    />
                    <div className="flex flex-wrap gap-1">
                      {[
                        { label: "Каждую минуту", value: "* * * * *" },
                        { label: "Каждый час", value: "0 * * * *" },
                        { label: "Каждый день в 00:00", value: "0 0 * * *" },
                        { label: "Каждую неделю", value: "0 0 * * 0" },
                        { label: "Каждый месяц", value: "0 0 1 * *" },
                      ].map((preset) => (
                        <Button
                          key={preset.value}
                          size="sm"
                          variant="outline"
                          className="text-xs"
                          onClick={() => setEditCronSchedule(preset.value)}
                          data-testid={`button-edit-cron-preset-${preset.value.replace(/\s+/g, '-')}`}
                        >
                          {preset.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>Команда</Label>
                    <Input
                      placeholder="/path/to/script.sh"
                      value={editCronCommand}
                      onChange={(e) => setEditCronCommand(e.target.value)}
                      data-testid="input-edit-cron-command"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Комментарий (опционально)</Label>
                    <Input
                      placeholder="Описание задачи"
                      value={editCronComment}
                      onChange={(e) => setEditCronComment(e.target.value)}
                      data-testid="input-edit-cron-comment"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => {
                      setEditCronJobId(null);
                      setEditCronSchedule("");
                      setEditCronCommand("");
                      setEditCronComment("");
                    }} data-testid="button-cancel-edit-cron">
                      Отмена
                    </Button>
                    <Button
                      onClick={() => editCronJob(editCronJobId!, editCronSchedule, editCronCommand, editCronComment)}
                      disabled={cronActionLoading === `edit-${editCronJobId}` || !editCronSchedule.trim() || !editCronCommand.trim()}
                      data-testid="button-submit-edit-cron"
                    >
                      {cronActionLoading === `edit-${editCronJobId}` ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                      Сохранить
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>

            <AlertDialog open={!!deleteCronJobId} onOpenChange={(open) => !open && setDeleteCronJobId(null)}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Удалить cron задачу?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Это действие нельзя отменить. Задача будет удалена из crontab.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel data-testid="button-cancel-delete-cron">Отмена</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => deleteCronJobId && deleteCronJob(deleteCronJobId)}
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    data-testid="button-confirm-delete-cron"
                  >
                    Удалить
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </TabsContent>

          <TabsContent value="system" className="space-y-4 mt-0">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-4">
                <CardTitle className="text-sm flex items-center gap-2">
                  <HardDrive className="w-4 h-4" />
                  Использование диска
                </CardTitle>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={fetchDiskUsage}
                  disabled={diskLoading}
                  data-testid="button-refresh-disk"
                >
                  {diskLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                </Button>
              </CardHeader>
              <CardContent>
                {diskLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                    <span className="ml-2 text-sm text-muted-foreground">Загрузка...</span>
                  </div>
                ) : diskUsage.length === 0 ? (
                  <div className="text-center py-4 text-muted-foreground">
                    <p className="text-sm">Нажмите кнопку обновления для загрузки данных</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {diskUsage.map((disk, index) => (
                      <div key={index} className="space-y-2" data-testid={`disk-row-${index}`}>
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-medium truncate max-w-[200px]">{disk.mountpoint}</span>
                          <span className="text-muted-foreground">
                            {((disk.used || 0) / 1024 / 1024 / 1024).toFixed(1)} / {((disk.size || 0) / 1024 / 1024 / 1024).toFixed(1)} GB
                          </span>
                        </div>
                        <div className="h-2 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all ${disk.percent > 90 ? 'bg-destructive' : disk.percent > 70 ? 'bg-yellow-500' : 'bg-primary'}`}
                            style={{ width: `${disk.percent || 0}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span className="font-mono">{disk.filesystem}</span>
                          <span>{(disk.percent || 0).toFixed(1)}% использовано</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-4">
                <CardTitle className="text-sm flex items-center gap-2">
                  <FolderOpen className="w-4 h-4" />
                  Большие файлы
                </CardTitle>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={findLargeFiles}
                  disabled={largeFilesLoading}
                  data-testid="button-find-large-files"
                >
                  {largeFilesLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  <span className="ml-1 hidden sm:inline">Найти</span>
                </Button>
              </CardHeader>
              <CardContent>
                {largeFilesLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                    <span className="ml-2 text-sm text-muted-foreground">Поиск...</span>
                  </div>
                ) : largeFiles.length === 0 ? (
                  <div className="text-center py-4 text-muted-foreground">
                    <p className="text-sm">Нажмите кнопку для поиска больших файлов</p>
                  </div>
                ) : (
                  <ScrollArea className="h-[200px]">
                    <div className="space-y-2">
                      {largeFiles.map((file, index) => (
                        <div
                          key={index}
                          className="flex items-center justify-between p-2 rounded border bg-card text-sm"
                          data-testid={`large-file-row-${index}`}
                        >
                          <span className="font-mono text-xs truncate max-w-[300px]">{file.path}</span>
                          <div className="flex items-center gap-2">
                            <Badge variant="secondary" className="text-xs">{file.size}</Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Trash2 className="w-4 h-4" />
                  Очистка системы
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground mb-4">
                  Удаление временных файлов, кэша apt и логов журнала старше 7 дней.
                </p>
                <Button
                  variant="outline"
                  onClick={systemCleanup}
                  disabled={cleanupLoading}
                  data-testid="button-system-cleanup"
                >
                  {cleanupLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Trash2 className="w-4 h-4 mr-2" />}
                  Запустить очистку
                </Button>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm flex items-center gap-2">
                    <RotateCcw className="w-4 h-4" />
                    Перезагрузка
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground mb-4">
                    Перезагрузить сервер
                  </p>
                  <Button
                    variant="outline"
                    onClick={() => setRebootConfirmOpen(true)}
                    disabled={systemActionLoading === "reboot"}
                    data-testid="button-reboot"
                  >
                    {systemActionLoading === "reboot" ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <RotateCcw className="w-4 h-4 mr-2" />}
                    Перезагрузить
                  </Button>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-sm flex items-center gap-2 text-destructive">
                    <Skull className="w-4 h-4" />
                    Выключение
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground mb-4">
                    Выключить сервер
                  </p>
                  <Button
                    variant="destructive"
                    onClick={() => setShutdownConfirmOpen(true)}
                    disabled={systemActionLoading === "shutdown"}
                    data-testid="button-shutdown"
                  >
                    {systemActionLoading === "shutdown" ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Skull className="w-4 h-4 mr-2" />}
                    Выключить
                  </Button>
                </CardContent>
              </Card>
            </div>

            <AlertDialog open={rebootConfirmOpen} onOpenChange={setRebootConfirmOpen}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Перезагрузить сервер?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Сервер будет перезагружен. Все активные соединения будут прерваны.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel data-testid="button-cancel-reboot">Отмена</AlertDialogCancel>
                  <AlertDialogAction onClick={systemReboot} data-testid="button-confirm-reboot">
                    Перезагрузить
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={shutdownConfirmOpen} onOpenChange={setShutdownConfirmOpen}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Выключить сервер?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Сервер будет выключен. Для повторного запуска потребуется физический доступ или управление через панель хостинга.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel data-testid="button-cancel-shutdown">Отмена</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={systemShutdown}
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    data-testid="button-confirm-shutdown"
                  >
                    Выключить
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

interface GroupFormData {
  name: string;
  description?: string;
  color?: string;
}

interface GroupDialogProps {
  group?: ServerGroup | null;
  isOpen: boolean;
  onClose: () => void;
}

function GroupDialog({ group, isOpen, onClose }: GroupDialogProps) {
  const { toast } = useToast();
  const form = useForm<GroupFormData>({
    resolver: zodResolver(insertServerGroupSchema),
    defaultValues: {
      name: group?.name || "",
      description: group?.description || "",
      color: group?.color || "#3b82f6",
    },
  });

  useEffect(() => {
    if (group) {
      form.reset({
        name: group.name,
        description: group.description || "",
        color: group.color || "#3b82f6",
      });
    } else {
      form.reset({
        name: "",
        description: "",
        color: "#3b82f6",
      });
    }
  }, [group, form]);

  const createGroupMutation = useMutation({
    mutationFn: async (data: GroupFormData) => {
      return apiRequest("POST", "/api/server-groups", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/server-groups"] });
      toast({ title: "Группа создана" });
      onClose();
    },
  });

  const updateGroupMutation = useMutation({
    mutationFn: async (data: GroupFormData) => {
      return apiRequest("PATCH", `/api/server-groups/${group?.id}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/server-groups"] });
      toast({ title: "Группа обновлена" });
      onClose();
    },
  });

  const onSubmit = (data: GroupFormData) => {
    if (group) {
      updateGroupMutation.mutate(data);
    } else {
      createGroupMutation.mutate(data);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-lg" data-testid="dialog-group">
        <DialogHeader>
          <DialogTitle>{group ? "Редактировать группу" : "Создать группу"}</DialogTitle>
          <DialogDescription>
            {group ? "Измените параметры группы серверов" : "Создайте новую группу для организации серверов"}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Название</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder="Production Servers" data-testid="input-group-name" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Описание</FormLabel>
                  <FormControl>
                    <Textarea {...field} placeholder="Серверы продакшн окружения" data-testid="input-group-description" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="color"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Цвет</FormLabel>
                  <FormControl>
                    <div className="flex items-center gap-2">
                      <Input {...field} type="color" className="w-20 h-10" data-testid="input-group-color" />
                      <span className="text-sm text-muted-foreground">{field.value}</span>
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" className="w-full" disabled={createGroupMutation.isPending || updateGroupMutation.isPending} data-testid="button-save-group">
              {(createGroupMutation.isPending || updateGroupMutation.isPending) ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Сохранение...
                </>
              ) : (
                group ? "Сохранить" : "Создать"
              )}
            </Button>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

interface ApplyTriggersDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

function ApplyTriggersDialog({ isOpen, onClose }: ApplyTriggersDialogProps) {
  const { toast } = useToast();
  const [sourceServerId, setSourceServerId] = useState("");
  const [targetGroupId, setTargetGroupId] = useState("");

  const { data: servers = [] } = useQuery<ServerWithMetrics[]>({
    queryKey: ["/api/servers"],
  });

  const { data: groups = [] } = useQuery<ServerGroup[]>({
    queryKey: ["/api/server-groups"],
  });

  const applyTriggersMutation = useMutation({
    mutationFn: async ({ sourceServerId, targetGroupId }: { sourceServerId: string; targetGroupId: string }) => {
      return apiRequest("POST", `/api/server-groups/${targetGroupId}/apply-triggers`, { sourceServerId });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/triggers"] });
      toast({ title: "Триггеры применены", description: "Триггеры успешно скопированы ко всем серверам в группе" });
      onClose();
      setSourceServerId("");
      setTargetGroupId("");
    },
  });

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-lg" data-testid="dialog-apply-triggers">
        <DialogHeader>
          <DialogTitle>Применить триггеры к группе</DialogTitle>
          <DialogDescription>
            Скопируйте триггеры от одного сервера ко всем серверам в группе
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="source-server">Сервер-источник триггеров</Label>
            <Select value={sourceServerId} onValueChange={setSourceServerId}>
              <SelectTrigger data-testid="select-source-server">
                <SelectValue placeholder="Выберите сервер" />
              </SelectTrigger>
              <SelectContent>
                {servers.map((server) => (
                  <SelectItem key={server.id} value={server.id}>
                    {server.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="target-group">Целевая группа</Label>
            <Select value={targetGroupId} onValueChange={setTargetGroupId}>
              <SelectTrigger data-testid="select-target-group">
                <SelectValue placeholder="Выберите группу" />
              </SelectTrigger>
              <SelectContent>
                {groups.map((group) => (
                  <SelectItem key={group.id} value={group.id}>
                    {group.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            onClick={() => applyTriggersMutation.mutate({ sourceServerId, targetGroupId })}
            disabled={!sourceServerId || !targetGroupId || applyTriggersMutation.isPending}
            className="w-full"
            data-testid="button-apply-triggers"
          >
            {applyTriggersMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Применение...
              </>
            ) : (
              'Применить триггеры'
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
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
  formatBytes 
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
          <CardTitle className="text-base sm:text-lg truncate flex-1 min-w-0" data-testid={`text-server-name-${server.id}`}>{server.name}</CardTitle>
          <div className="shrink-0 mt-0.5">{getStatusBadge(server)}</div>
        </div>
        <div className="flex items-center gap-2 flex-wrap mt-1">
          <p className="text-xs sm:text-sm text-muted-foreground truncate max-w-[140px] sm:max-w-[180px] lg:max-w-[220px]" title={server.hostname || undefined}>{server.hostname}</p>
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
            <span className="font-semibold text-right min-w-0 truncate" data-testid={`text-cpu-${server.id}`}>{server.latestMetric.cpuUsage}%</span>
            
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

export default function ServersModule() {
  const { toast } = useToast();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [selectedServer, setSelectedServer] = useState<ServerWithMetrics | null>(null);
  const [newServer, setNewServer] = useState({ name: "", groupId: null as string | null, tags: [] as string[] });
  const [newTag, setNewTag] = useState("");
  const [isGroupDialogOpen, setIsGroupDialogOpen] = useState(false);
  const [createdServer, setCreatedServer] = useState<Server | null>(null);
  const [isInstallDialogOpen, setIsInstallDialogOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<ServerGroup | null>(null);
  const [deleteGroupId, setDeleteGroupId] = useState<string | null>(null);
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string>("all");
  const [selectedTagsFilter, setSelectedTagsFilter] = useState<string[]>([]);
  const [tagFilterLogic, setTagFilterLogic] = useState<"OR" | "AND">("OR");
  const [draggedServerId, setDraggedServerId] = useState<string | null>(null);
  const [isApplyTriggersOpen, setIsApplyTriggersOpen] = useState(false);
  const { isConnected, lastMessage } = useWebSocket(true);

  const { data: servers = [], isLoading } = useQuery<ServerWithMetrics[]>({
    queryKey: ["/api/servers"],
  });

  const { data: groups = [] } = useQuery<ServerGroup[]>({
    queryKey: ["/api/server-groups"],
  });

  const { data: allTags = [] } = useQuery<string[]>({
    queryKey: ["/api/tags"],
  });

  const handleRefresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["/api/servers"] });
    await queryClient.invalidateQueries({ queryKey: ["/api/server-groups"] });
    await queryClient.invalidateQueries({ queryKey: ["/api/tags"] });
  }, []);

  const { scrollContainerRef, pullDistance, isRefreshing, isPulling, refreshStatus } = usePullToRefresh({
    onRefresh: handleRefresh,
    enabled: true,
    threshold: 80,
  });

  const { data: allServerTags = [] } = useQuery<ServerTag[]>({
    queryKey: ["/api/all-server-tags"],
    queryFn: async () => {
      const tags: ServerTag[] = [];
      for (const server of servers) {
        const serverTags = await fetch(`/api/servers/${server.id}/tags`).then(r => r.json());
        tags.push(...serverTags);
      }
      return tags;
    },
    enabled: servers.length > 0,
  });

  useEffect(() => {
    if (lastMessage) {
      if (lastMessage.type === "metrics") {
        const servers = queryClient.getQueryData<ServerWithMetrics[]>(["/api/servers"]);
        if (servers && Array.isArray(servers)) {
          const updatedServers = servers
            .filter((server): server is ServerWithMetrics => server != null)
            .map(server => 
              server.id === lastMessage.serverId 
                ? { ...server, latestMetric: lastMessage.data, status: "online" as const }
                : server
            );
          queryClient.setQueryData(["/api/servers"], updatedServers);
        }
        queryClient.invalidateQueries({ queryKey: ["/api/metrics", lastMessage.serverId] });
      }
      
      if (lastMessage.type === "server_status") {
        const newStatus = lastMessage.data?.status ?? lastMessage.status;
        if (newStatus !== undefined && newStatus !== null) {
          const servers = queryClient.getQueryData<ServerWithMetrics[]>(["/api/servers"]);
          if (servers && Array.isArray(servers)) {
            const updatedServers = servers
              .filter((server): server is ServerWithMetrics => server != null)
              .map(server => 
                server.id === lastMessage.serverId 
                  ? { ...server, status: newStatus }
                  : server
              );
            queryClient.setQueryData(["/api/servers"], updatedServers);
          }
          queryClient.invalidateQueries({ queryKey: ["/api/metrics", lastMessage.serverId] });
        }
      }
      
      if (lastMessage.type === "trigger_alert" && lastMessage.data) {
        toast({
          title: "Сработал триггер!",
          description: `Сервер: ${lastMessage.data.server?.name || 'Unknown'} - ${lastMessage.data.trigger?.name || 'Unknown'}`,
          variant: "destructive",
        });
      }
    }
  }, [lastMessage, toast]);

  const createServerMutation = useMutation({
    mutationFn: async (serverData: { name: string; groupId: string | null; tags: string[] }) => {
      const response = await apiRequest("POST", "/api/servers", {
        name: serverData.name,
        groupId: serverData.groupId,
      });
      const server = await response.json();
      
      if (serverData.tags.length > 0) {
        for (const tag of serverData.tags) {
          try {
            await apiRequest("POST", `/api/servers/${server.id}/tags`, { tag });
          } catch (error) {
            console.error(`Failed to add tag ${tag}:`, error);
          }
        }
      }
      
      return server;
    },
    onSuccess: (server) => {
      queryClient.invalidateQueries({ queryKey: ["/api/servers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/tags"] });
      setCreatedServer(server);
      setNewServer({ name: "", groupId: null, tags: [] });
      setNewTag("");
      setIsAddDialogOpen(false);
      setIsInstallDialogOpen(true);
      toast({ title: "Сервер создан", description: "Настройте установку агента" });
    },
  });

  const updateServerGroupMutation = useMutation({
    mutationFn: async ({ serverId, groupId }: { serverId: string; groupId: string | null }) => {
      return apiRequest("PATCH", `/api/servers/${serverId}`, { groupId });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/servers"] });
      toast({ title: "Сервер перемещён" });
    },
  });

  const deleteGroupMutation = useMutation({
    mutationFn: async (groupId: string) => {
      return apiRequest("DELETE", `/api/server-groups/${groupId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/server-groups"] });
      queryClient.invalidateQueries({ queryKey: ["/api/servers"] });
      toast({ title: "Группа удалена" });
      setDeleteGroupId(null);
    },
  });

  const formatBytes = useCallback((bytes: number) => {
    if (!bytes) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }, []);

  const getStatusBadge = useCallback((server: ServerWithMetrics | undefined | null) => {
    if (!server) {
      return <Badge variant="secondary" className="gap-1"><XCircle className="w-3 h-3" /> Unknown</Badge>;
    }
    if (server.status === "online") {
      return <Badge variant="default" className="gap-1"><CheckCircle2 className="w-3 h-3" /> Online</Badge>;
    }
    return <Badge variant="destructive" className="gap-1"><XCircle className="w-3 h-3" /> Offline</Badge>;
  }, []);

  const filteredServers = useMemo(() => {
    return servers.filter((server): server is ServerWithMetrics => {
      if (!server) return false;
      
      let groupMatch = true;
      if (selectedGroupFilter !== "all") {
        if (selectedGroupFilter === "none") {
          groupMatch = !server.groupId;
        } else {
          groupMatch = server.groupId === selectedGroupFilter;
        }
      }

      let tagMatch = true;
      if (selectedTagsFilter.length > 0) {
        const serverTagsList = allServerTags.filter(t => t.serverId === server.id).map(t => t.tag);
        if (tagFilterLogic === "OR") {
          tagMatch = selectedTagsFilter.some(tag => serverTagsList.includes(tag));
        } else {
          tagMatch = selectedTagsFilter.every(tag => serverTagsList.includes(tag));
        }
      }

      return groupMatch && tagMatch;
    });
  }, [servers, selectedGroupFilter, selectedTagsFilter, tagFilterLogic, allServerTags]);

  const handleDragStart = useCallback((serverId: string) => {
    setDraggedServerId(serverId);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
  }, []);

  const handleDrop = useCallback((groupId: string | null) => {
    if (draggedServerId) {
      updateServerGroupMutation.mutate({ serverId: draggedServerId, groupId });
      setDraggedServerId(null);
    }
  }, [draggedServerId, updateServerGroupMutation]);

  const openEditGroup = (group: ServerGroup) => {
    setEditingGroup(group);
    setIsGroupDialogOpen(true);
  };

  const openCreateGroup = () => {
    setEditingGroup(null);
    setIsGroupDialogOpen(true);
  };

  if (isLoading) {
    return (
      <div className="p-4 sm:p-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3 sm:gap-4">
          <SkeletonServerCard />
          <SkeletonServerCard />
          <SkeletonServerCard />
          <SkeletonServerCard />
          <SkeletonServerCard />
          <SkeletonServerCard />
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-4 sm:space-y-6 h-full flex flex-col overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold truncate" data-testid="text-page-title">Мониторинг серверов</h1>
          <p className="text-sm sm:text-base text-muted-foreground flex items-center flex-wrap gap-1">
            <span className="truncate">Управление и мониторинг VPS/VDS</span>
            <span className={`shrink-0 ${isConnected ? 'text-green-500' : 'text-destructive'}`} data-testid="text-websocket-status">
              ● {isConnected ? 'Подключено' : 'Отключено'}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <Button variant="outline" size="sm" onClick={() => setIsApplyTriggersOpen(true)} data-testid="button-apply-triggers-dialog" className="text-xs sm:text-sm">
            <Copy className="w-4 h-4 sm:mr-2" />
            <span className="hidden sm:inline">Применить триггеры</span>
          </Button>
          <Button variant="outline" size="sm" onClick={openCreateGroup} data-testid="button-create-group" className="text-xs sm:text-sm">
            <FolderOpen className="w-4 h-4 sm:mr-2" />
            <span className="hidden sm:inline">Создать группу</span>
          </Button>
          <Button size="sm" onClick={() => setIsAddDialogOpen(true)} data-testid="button-add-server" className="text-xs sm:text-sm">
            <Plus className="w-4 h-4 sm:mr-2" />
            <span className="hidden sm:inline">Добавить сервер</span>
          </Button>
        </div>
      </div>

      {groups.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 shrink-0">
          <Label className="shrink-0 text-sm">Фильтр по группе:</Label>
          <Select value={selectedGroupFilter} onValueChange={setSelectedGroupFilter}>
            <SelectTrigger className="w-full sm:w-48 md:w-64" data-testid="select-group-filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все серверы</SelectItem>
              <SelectItem value="none">Без группы</SelectItem>
              {groups.map((group) => (
                <SelectItem key={group.id} value={group.id}>
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: group.color }} />
                    {group.name}
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {allTags.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 flex-wrap shrink-0">
          <Label className="shrink-0 text-sm">Фильтр по тегам:</Label>
          <div className="flex items-center gap-2 flex-wrap">
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" className="w-full sm:w-48 md:w-64" data-testid="filter-tags">
                  <Tag className="w-4 h-4 mr-2" />
                  {selectedTagsFilter.length === 0 
                    ? "Выберите теги" 
                    : `Выбрано: ${selectedTagsFilter.length}`}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 p-0" align="start">
                <Command>
                  <CommandInput placeholder="Поиск тегов..." />
                  <CommandList>
                    <CommandEmpty>Теги не найдены</CommandEmpty>
                    <CommandGroup>
                      {allTags.map((tag) => {
                        const isSelected = selectedTagsFilter.includes(tag);
                        return (
                          <CommandItem
                            key={tag}
                            value={tag}
                            onSelect={() => {
                              setSelectedTagsFilter(prev => 
                                isSelected 
                                  ? prev.filter(t => t !== tag)
                                  : [...prev, tag]
                              );
                            }}
                            data-testid={`filter-tag-option-${tag}`}
                          >
                            <div className={`mr-2 flex h-4 w-4 items-center justify-center rounded-sm border ${isSelected ? 'bg-primary text-primary-foreground' : 'opacity-50'}`}>
                              {isSelected && <CheckCircle2 className="h-3 w-3" />}
                            </div>
                            {tag}
                          </CommandItem>
                        );
                      })}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {selectedTagsFilter.length > 0 && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setTagFilterLogic(prev => prev === "OR" ? "AND" : "OR")}
                  data-testid="toggle-tag-logic"
                >
                  {tagFilterLogic}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedTagsFilter([])}
                  data-testid="button-clear-tag-filter"
                  aria-label="Очистить фильтр тегов"
                >
                  <X className="w-4 h-4" />
                </Button>
              </>
            )}
          </div>
          {selectedTagsFilter.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {selectedTagsFilter.map(tag => (
                <Badge key={tag} variant="secondary" data-testid={`selected-filter-tag-${tag}`}>
                  {tag}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}

      {groups.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Layers className="w-5 h-5" />
              Группы серверов
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
              {groups.map((group) => {
                const groupServers = servers.filter((s) => s.groupId === group.id);
                return (
                  <div
                    key={group.id}
                    className="p-4 border rounded-lg hover-elevate"
                    onDragOver={handleDragOver}
                    onDrop={() => handleDrop(group.id)}
                    data-testid={`group-${group.id}`}
                  >
                    <div className="flex items-start justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <div className="w-4 h-4 rounded-full" style={{ backgroundColor: group.color }} />
                        <h3 className="font-semibold" data-testid={`text-group-name-${group.id}`}>{group.name}</h3>
                      </div>
                      <div className="flex gap-1">
                        <Button variant="ghost" size="sm" onClick={() => openEditGroup(group)} data-testid={`button-edit-group-${group.id}`} aria-label={`Редактировать группу ${group.name}`}>
                          <Edit className="w-3 h-3" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setDeleteGroupId(group.id)} data-testid={`button-delete-group-${group.id}`} aria-label={`Удалить группу ${group.name}`}>
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground mb-2">{group.description}</p>
                    <p className="text-xs text-muted-foreground">Серверов: {groupServers.length}</p>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {servers.length === 0 ? (
        <EmptyState
          icon={ServerIcon}
          title="Добавьте первый сервер для мониторинга"
          description="Отслеживайте производительность серверов, получайте уведомления о проблемах и анализируйте метрики в реальном времени"
          actionLabel="Добавить сервер"
          onAction={() => setIsAddDialogOpen(true)}
          hint="После добавления сервера настройте триггеры для автоматических уведомлений"
        />
      ) : (
        <div ref={scrollContainerRef} className="flex-1 min-h-0 overflow-auto relative">
          <PullToRefreshIndicator pullDistance={pullDistance} refreshStatus={refreshStatus} />
          <LayoutGroup>
            <AnimatePresence mode="popLayout">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3 sm:gap-4 pb-4">
                {filteredServers.map((server) => {
                  const serverGroup = groups.find((g) => g.id === server.groupId);
                  return (
                    <motion.div
                      key={server.id}
                      layoutId={server.id}
                      layout="position"
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -20 }}
                      transition={{
                        duration: 0.3,
                        ease: "easeInOut"
                      }}
                      className="h-full"
                    >
                      <ServerCard
                        server={server}
                        serverGroup={serverGroup}
                        onDragStart={handleDragStart}
                        onClick={setSelectedServer}
                        getStatusBadge={getStatusBadge}
                        formatBytes={formatBytes}
                      />
                    </motion.div>
                  );
                })}
              </div>
            </AnimatePresence>
          </LayoutGroup>
        </div>
      )}

      {selectedGroupFilter === "none" && servers.filter((s) => !s.groupId).length > 0 && (
        <div
          className="border-2 border-dashed rounded-lg p-8 text-center hover-elevate"
          onDragOver={handleDragOver}
          onDrop={() => handleDrop(null)}
          data-testid="drop-zone-no-group"
        >
          <p className="text-sm text-muted-foreground">
            Перетащите сервер сюда, чтобы убрать его из группы
          </p>
        </div>
      )}

      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-lg" data-testid="dialog-add-server">
          <DialogHeader>
            <DialogTitle>Добавить новый сервер</DialogTitle>
            <DialogDescription>Укажите название и параметры сервера</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Название</Label>
              <Input id="name" value={newServer.name} onChange={(e) => setNewServer({ ...newServer, name: e.target.value })} placeholder="Production Server" data-testid="input-server-name" />
            </div>
            {groups.length > 0 && (
              <div className="space-y-2">
                <Label htmlFor="group">Группа (опционально)</Label>
                <Select value={newServer.groupId || "none"} onValueChange={(value) => setNewServer({ ...newServer, groupId: value === "none" ? null : value })}>
                  <SelectTrigger data-testid="select-server-group">
                    <SelectValue placeholder="Без группы" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Без группы</SelectItem>
                    {groups.map((group) => (
                      <SelectItem key={group.id} value={group.id}>
                        <div className="flex items-center gap-2">
                          <div className="w-3 h-3 rounded-full" style={{ backgroundColor: group.color }} />
                          {group.name}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="tags">Теги</Label>
              <div className="flex gap-2">
                <Input
                  id="tags"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && newTag.trim()) {
                      e.preventDefault();
                      if (!newServer.tags.includes(newTag.trim())) {
                        setNewServer({ ...newServer, tags: [...newServer.tags, newTag.trim()] });
                      }
                      setNewTag("");
                    }
                  }}
                  placeholder="Добавить тег"
                  data-testid="input-server-tag"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (newTag.trim() && !newServer.tags.includes(newTag.trim())) {
                      setNewServer({ ...newServer, tags: [...newServer.tags, newTag.trim()] });
                      setNewTag("");
                    }
                  }}
                  disabled={!newTag.trim()}
                  data-testid="button-add-tag"
                >
                  <Plus className="w-4 h-4" />
                </Button>
              </div>
              {newServer.tags.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {newServer.tags.map((tag, index) => (
                    <Badge key={index} variant="secondary" className="gap-1" data-testid={`badge-tag-${tag}`}>
                      {tag}
                      <X
                        className="w-3 h-3 cursor-pointer"
                        onClick={() => setNewServer({ ...newServer, tags: newServer.tags.filter((_, i) => i !== index) })}
                        data-testid={`button-remove-tag-${tag}`}
                      />
                    </Badge>
                  ))}
                </div>
              )}
            </div>
            <Button
              onClick={() => createServerMutation.mutate(newServer)}
              disabled={!newServer.name || createServerMutation.isPending}
              className="w-full"
              data-testid="button-create-server"
            >
              {createServerMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Создание...
                </>
              ) : (
                'Создать сервер'
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {selectedServer && (
        <ServerDetailModal
          server={selectedServer}
          isOpen={!!selectedServer}
          onClose={() => setSelectedServer(null)}
        />
      )}

      <GroupDialog
        group={editingGroup}
        isOpen={isGroupDialogOpen}
        onClose={() => {
          setIsGroupDialogOpen(false);
          setEditingGroup(null);
        }}
      />

      <ApplyTriggersDialog
        isOpen={isApplyTriggersOpen}
        onClose={() => setIsApplyTriggersOpen(false)}
      />

      <AgentInstallDialog
        server={createdServer}
        isOpen={isInstallDialogOpen}
        onClose={() => {
          setIsInstallDialogOpen(false);
          setCreatedServer(null);
        }}
      />

      <AlertDialog open={!!deleteGroupId} onOpenChange={(open) => !open && setDeleteGroupId(null)}>
        <AlertDialogContent data-testid="dialog-delete-group">
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить группу?</AlertDialogTitle>
            <AlertDialogDescription>
              Группа будет удалена, но серверы останутся без группы. Это действие нельзя отменить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-group">Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteGroupId && deleteGroupMutation.mutate(deleteGroupId)} data-testid="button-confirm-delete-group">
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
