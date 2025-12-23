import { useState, memo, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LineChart, Line, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { TrendingUp, BarChart3 } from "lucide-react";
import { sanitizeText } from "@/lib/sanitize";
import { Server as ServerType, Metric } from "@shared/schema";
import { format } from "date-fns";

interface ChartWidgetProps {
  serverId: string;
  colorTheme?: string;
  visibleMetrics?: string[];
}

const ChartWidget = memo(function ChartWidget({ serverId, colorTheme, visibleMetrics = [] }: ChartWidgetProps) {
  const [metricType, setMetricType] = useState<string>("cpu");

  const { data: servers = [] } = useQuery<ServerType[]>({
    queryKey: ["/api/servers"],
  });

  const server = servers.find(s => s.id === serverId);

  const availableMetrics = ["cpu", "ram", "disk", "network_rx", "network_tx", "disk_io_read", "disk_io_write", "cpu_temp"];
  const filteredMetrics = visibleMetrics.length > 0 
    ? availableMetrics.filter(m => visibleMetrics.includes(m))
    : availableMetrics;

  useEffect(() => {
    if (!filteredMetrics.includes(metricType) && filteredMetrics.length > 0) {
      setMetricType(filteredMetrics[0]);
    }
  }, [filteredMetrics, metricType]);

  const { data: metrics = [] } = useQuery<Metric[]>({
    queryKey: [`/api/metrics/${serverId}`],
    enabled: !!server,
  });

  const chartData = useMemo(() => {
    if (!server) return [];
    return metrics.slice(0, 20).reverse().map((metric) => {
      let value: number | null = null;
      switch (metricType) {
        case "cpu":
          value = metric.cpuUsage ?? null;
          break;
        case "ram":
          value = metric.ramTotal > 0 ? Math.round((metric.ramUsed / metric.ramTotal) * 100) : null;
          break;
        case "disk":
          value = metric.diskTotal > 0 ? Math.round((metric.diskUsed / metric.diskTotal) * 100) : null;
          break;
        case "network_rx":
          value = metric.networkRx !== null && metric.networkRx !== undefined 
            ? (metric.networkRx >= 1024 * 1024 
              ? Math.round(metric.networkRx / 1024 / 1024 * 100) / 100
              : Math.round(metric.networkRx / 1024 * 10) / 10)
            : null;
          break;
        case "network_tx":
          value = metric.networkTx !== null && metric.networkTx !== undefined 
            ? (metric.networkTx >= 1024 * 1024 
              ? Math.round(metric.networkTx / 1024 / 1024 * 100) / 100
              : Math.round(metric.networkTx / 1024 * 10) / 10)
            : null;
          break;
        case "disk_io_read":
          value = metric.diskReadBytes !== null && metric.diskReadBytes !== undefined ? Math.round(metric.diskReadBytes / 1024 / 1024) : null;
          break;
        case "disk_io_write":
          value = metric.diskWriteBytes !== null && metric.diskWriteBytes !== undefined ? Math.round(metric.diskWriteBytes / 1024 / 1024) : null;
          break;
        case "cpu_temp":
          value = metric.cpuTemperature !== null && metric.cpuTemperature !== undefined ? parseFloat(metric.cpuTemperature.toFixed(1)) : null;
          break;
      }

      return {
        time: format(new Date(metric.timestamp), "HH:mm"),
        value,
      };
    }).filter(item => item.value !== null);
  }, [server, metrics, metricType]);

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
      <Card className="h-full flex flex-col" data-testid="widget-chart-empty">
        <CardContent className="flex items-center justify-center flex-1">
          <p className="text-sm text-muted-foreground">Сервер не найден</p>
        </CardContent>
      </Card>
    );
  }

  const getMetricLabel = (type: string) => {
    switch (type) {
      case "cpu": return "CPU %";
      case "ram": return "RAM %";
      case "disk": return "Disk %";
      case "network_rx": return "Net RX";
      case "network_tx": return "Net TX";
      case "disk_io_read": return "Disk R";
      case "disk_io_write": return "Disk W";
      case "cpu_temp": return "Temp";
      default: return type;
    }
  };

  const getGradientId = (type: string) => `gradient-${type}-${serverId}`;

  const getGradientColors = (type: string) => {
    switch (type) {
      case "cpu": return { start: "hsl(var(--primary))", end: "transparent" };
      case "ram": return { start: "hsl(217, 91%, 60%)", end: "transparent" };
      case "disk": return { start: "hsl(48, 96%, 53%)", end: "transparent" };
      case "network_rx": return { start: "#8b5cf6", end: "#8b5cf610" };
      case "network_tx": return { start: "#ec4899", end: "#ec489910" };
      case "disk_io_read": return { start: "#14b8a6", end: "#14b8a610" };
      case "disk_io_write": return { start: "#f97316", end: "#f9731610" };
      case "cpu_temp": return { start: "#ef4444", end: "#ef444410" };
      default: return { start: "hsl(var(--primary))", end: "transparent" };
    }
  };

  const currentValue = chartData.length > 0 ? chartData[chartData.length - 1]?.value : null;
  
  const formatCurrentValue = (value: number | null) => {
    if (value === null) return 'N/A';
    if (metricType === 'cpu' || metricType === 'ram' || metricType === 'disk') return `${value}%`;
    if (metricType === 'cpu_temp') return `${value}°C`;
    return value.toString();
  };

  const formatYAxisTick = (value: number) => {
    if (metricType === 'cpu' || metricType === 'ram' || metricType === 'disk') return `${value}%`;
    if (metricType === 'cpu_temp') return `${value}°`;
    return value.toString();
  };

  return (
    <Card className={`h-full flex flex-col overflow-hidden ${getThemeClasses()}`} data-testid={`widget-chart-${serverId}`}>
      <CardHeader className="p-3 pb-1 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-xs sm:text-sm flex items-center gap-1.5 min-w-0 flex-1">
            <TrendingUp className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{sanitizeText(server.name)}</span>
          </CardTitle>
          {currentValue !== null && (
            <div className="text-sm sm:text-base font-bold shrink-0" style={{ color: getGradientColors(metricType).start }}>
              {formatCurrentValue(currentValue)}
            </div>
          )}
        </div>
        <Select value={metricType} onValueChange={setMetricType}>
          <SelectTrigger className="w-full h-7 text-xs mt-1.5" data-testid="select-metric-type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {filteredMetrics.map(m => (
              <SelectItem key={m} value={m} className="text-xs">
                {getMetricLabel(m)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="flex-1 min-h-0 p-2 pt-1">
        {chartData.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center mb-2">
              <BarChart3 className="w-4 h-4 text-muted-foreground" />
            </div>
            <p className="text-xs font-medium">Нет данных</p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart 
              key={metricType}
              data={chartData} 
              margin={{ top: 5, right: 5, bottom: 0, left: -15 }}
            >
              <defs>
                <linearGradient id={getGradientId(metricType)} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={getGradientColors(metricType).start} stopOpacity={0.4}/>
                  <stop offset="95%" stopColor={getGradientColors(metricType).end} stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid 
                strokeDasharray="3 3" 
                stroke="hsl(var(--border))" 
                opacity={0.5}
                horizontal={true}
                vertical={false}
              />
              <XAxis
                dataKey="time"
                stroke="hsl(var(--muted-foreground))"
                fontSize={8}
                tickLine={false}
                axisLine={false}
                interval="preserveStartEnd"
                tick={{ fill: 'hsl(var(--muted-foreground))' }}
              />
              <YAxis
                stroke="hsl(var(--muted-foreground))"
                fontSize={8}
                tickLine={false}
                axisLine={false}
                width={30}
                tickFormatter={formatYAxisTick}
                tick={{ fill: 'hsl(var(--muted-foreground))' }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "hsl(var(--card))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: "6px",
                  padding: "4px 8px",
                  fontSize: "11px",
                }}
                labelStyle={{ color: "hsl(var(--muted-foreground))", fontSize: "10px" }}
                formatter={(value: any) => [formatCurrentValue(value), getMetricLabel(metricType)]}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke="none"
                fill={`url(#${getGradientId(metricType)})`}
                fillOpacity={1}
                isAnimationActive={true}
                animationDuration={600}
                connectNulls={true}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke={getGradientColors(metricType).start}
                strokeWidth={1.5}
                dot={false}
                activeDot={{ r: 3, fill: getGradientColors(metricType).start }}
                isAnimationActive={true}
                animationDuration={600}
                connectNulls={true}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
});

export default ChartWidget;
