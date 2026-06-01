import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, boolean, index, bigint, real, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  password: text("password").notNull(),
});

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
});

export const loginSchema = z.object({
  password: z.string().min(1, "Password is required"),
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type LoginData = z.infer<typeof loginSchema>;
export type User = typeof users.$inferSelect;

export const categories = pgTable("categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  color: text("color").notNull().default("#3b82f6"),
  password: text("password"),
  order: integer("order").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertCategorySchema = createInsertSchema(categories).omit({
  id: true,
  createdAt: true,
  order: true,
}).extend({
  password: z.string().min(4, "Password must be at least 4 characters").optional(),
});

export const updateCategorySchema = insertCategorySchema.partial();

export type InsertCategory = z.infer<typeof insertCategorySchema>;
export type UpdateCategory = z.infer<typeof updateCategorySchema>;
export type Category = typeof categories.$inferSelect;

export const notes = pgTable("notes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  categoryId: varchar("category_id").references(() => categories.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  priorityLevel: integer("priority_level").notNull().default(0),
  reminderDate: timestamp("reminder_date"),
  order: integer("order").notNull().default(0),
}, (table) => ({
  categoryIdx: index("notes_category_idx").on(table.categoryId),
  updatedAtIdx: index("notes_updated_at_idx").on(table.updatedAt),
}));

export const insertNoteSchema = createInsertSchema(notes).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  priorityLevel: true,
  order: true,
}).extend({
  reminderDate: z.union([z.string(), z.date(), z.null()]).optional(),
  categoryId: z.string().nullable().optional(),
});

export const updateNoteSchema = insertNoteSchema.partial();

export type InsertNote = z.infer<typeof insertNoteSchema>;
export type UpdateNote = z.infer<typeof updateNoteSchema>;
export type Note = typeof notes.$inferSelect;

export const siteCategories = pgTable("site_categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  color: text("color").notNull().default("#3b82f6"),
  password: text("password"),
  order: integer("order").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertSiteCategorySchema = createInsertSchema(siteCategories).omit({
  id: true,
  createdAt: true,
  order: true,
}).extend({
  password: z.string().min(4, "Password must be at least 4 characters").optional(),
});

export const updateSiteCategorySchema = insertSiteCategorySchema.partial();

export type InsertSiteCategory = z.infer<typeof insertSiteCategorySchema>;
export type UpdateSiteCategory = z.infer<typeof updateSiteCategorySchema>;
export type SiteCategory = typeof siteCategories.$inferSelect;

export const sites = pgTable("sites", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  url: text("url").notNull(),
  username: text("username").notNull().default(""),
  password: text("password").notNull().default(""),
  comment: text("comment").notNull().default(""),
  importance: integer("importance").notNull().default(0),
  categoryId: varchar("category_id").references(() => siteCategories.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  order: integer("order").notNull().default(0),
}, (table) => ({
  categoryIdx: index("sites_category_idx").on(table.categoryId),
}));

export const insertSiteSchema = createInsertSchema(sites).omit({
  id: true,
  createdAt: true,
  order: true,
  importance: true,
}).extend({
  categoryId: z.string().nullable().optional(),
  importance: z.number().int().min(0).max(2).optional(),
});

export const updateSiteSchema = insertSiteSchema.partial();

export type InsertSite = z.infer<typeof insertSiteSchema>;
export type UpdateSite = z.infer<typeof updateSiteSchema>;
export type Site = typeof sites.$inferSelect;

export const fileCategories = pgTable("file_categories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  color: text("color").notNull().default("#3b82f6"),
  password: text("password"),
  order: integer("order").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertFileCategorySchema = createInsertSchema(fileCategories).omit({
  id: true,
  createdAt: true,
  order: true,
}).extend({
  password: z.string().min(4, "Password must be at least 4 characters").optional(),
});

export const updateFileCategorySchema = insertFileCategorySchema.partial();

export type InsertFileCategory = z.infer<typeof insertFileCategorySchema>;
export type UpdateFileCategory = z.infer<typeof updateFileCategorySchema>;
export type FileCategory = typeof fileCategories.$inferSelect;

export const files = pgTable("files", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  size: integer("size").notNull(),
  type: text("type").notNull(),
  autoCategory: text("auto_category").notNull().default("other"),
  filePath: text("file_path").notNull(),
  categoryId: varchar("category_id").references(() => fileCategories.id, { onDelete: "set null" }),
  isPublic: boolean("is_public").notNull().default(false),
  uploadedAt: timestamp("uploaded_at").notNull().defaultNow(),
}, (table) => ({
  categoryIdx: index("files_category_idx").on(table.categoryId),
  uploadedAtIdx: index("files_uploaded_at_idx").on(table.uploadedAt),
}));

export const insertFileSchema = createInsertSchema(files).omit({
  id: true,
  uploadedAt: true,
}).extend({
  categoryId: z.string().nullable().optional(),
});

export const updateFileSchema = insertFileSchema.partial();

export type InsertFile = z.infer<typeof insertFileSchema>;
export type UpdateFile = z.infer<typeof updateFileSchema>;
export type File = typeof files.$inferSelect;

export const servers = pgTable("servers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  hostname: text("hostname"),
  apiKey: text("api_key").notNull(),
  status: text("status").notNull().default("offline"),
  lastSeen: timestamp("last_seen"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  groupId: varchar("group_id").references(() => serverGroups.id, { onDelete: "set null" }),
  internalIp: text("internal_ip"),
  externalIp: text("external_ip"),
  osInfo: text("os_info"),
  cpuCores: integer("cpu_cores"),
  ramTotal: bigint("ram_total", { mode: "number" }),
  diskTotal: bigint("disk_total", { mode: "number" }),
  architecture: text("architecture"),
  agentVersion: text("agent_version"),
  pendingUpdate: boolean("pending_update").default(false),
  pendingUpdateVersion: text("pending_update_version"),
  pendingUpdateTriggeredAt: timestamp("pending_update_triggered_at"),
}, (table) => ({
  groupIdx: index("servers_group_idx").on(table.groupId),
}));

export const insertServerSchema = createInsertSchema(servers).omit({
  id: true,
  apiKey: true,
  status: true,
  lastSeen: true,
  createdAt: true,
}).extend({
  hostname: z.string().nullable().optional(),
  groupId: z.string().nullable().optional(),
});

export const updateServerSchema = insertServerSchema.partial();

export type InsertServer = z.infer<typeof insertServerSchema>;
export type UpdateServer = z.infer<typeof updateServerSchema>;
export type Server = typeof servers.$inferSelect;

export const serverGroups = pgTable("server_groups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  color: text("color").notNull().default("#3b82f6"),
  order: integer("order").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertServerGroupSchema = createInsertSchema(serverGroups).omit({
  id: true,
  createdAt: true,
  order: true,
});

export const updateServerGroupSchema = insertServerGroupSchema.partial();

export type InsertServerGroup = z.infer<typeof insertServerGroupSchema>;
export type UpdateServerGroup = z.infer<typeof updateServerGroupSchema>;
export type ServerGroup = typeof serverGroups.$inferSelect;

export const serverTags = pgTable("server_tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  serverId: varchar("server_id").notNull().references(() => servers.id, { onDelete: "cascade" }),
  tag: text("tag").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  serverIdx: index("server_tags_server_idx").on(table.serverId),
  tagIdx: index("server_tags_tag_idx").on(table.tag),
}));

export const insertServerTagSchema = createInsertSchema(serverTags).omit({
  id: true,
  createdAt: true,
});

export const updateServerTagSchema = insertServerTagSchema.partial();

export type InsertServerTag = z.infer<typeof insertServerTagSchema>;
export type UpdateServerTag = z.infer<typeof updateServerTagSchema>;
export type ServerTag = typeof serverTags.$inferSelect;

export const metrics = pgTable("metrics", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  serverId: varchar("server_id").notNull().references(() => servers.id, { onDelete: "cascade" }),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
  cpuUsage: real("cpu_usage").notNull().default(0),
  cpuCores: integer("cpu_cores").notNull().default(0),
  loadAverage: text("load_average").notNull().default("0"),
  ramUsed: bigint("ram_used", { mode: "number" }).notNull().default(0),
  ramTotal: bigint("ram_total", { mode: "number" }).notNull().default(0),
  diskUsed: bigint("disk_used", { mode: "number" }).notNull().default(0),
  diskTotal: bigint("disk_total", { mode: "number" }).notNull().default(0),
  networkRx: bigint("network_rx", { mode: "number" }).notNull().default(0),
  networkTx: bigint("network_tx", { mode: "number" }).notNull().default(0),
  uptime: integer("uptime").notNull().default(0),
  processes: integer("processes").notNull().default(0),
  dockerContainersTotal: integer("docker_containers_total").notNull().default(0),
  dockerContainersRunning: integer("docker_containers_running").notNull().default(0),
  dockerContainersStopped: integer("docker_containers_stopped").notNull().default(0),
  dockerCpuUsageTotal: real("docker_cpu_usage_total").notNull().default(0),
  dockerRamUsageTotal: bigint("docker_ram_usage_total", { mode: "number" }).notNull().default(0),
  diskReadBytes: bigint("disk_read_bytes", { mode: "number" }),
  diskWriteBytes: bigint("disk_write_bytes", { mode: "number" }),
  cpuTemperature: real("cpu_temperature"),
  processMetrics: jsonb("process_metrics"),
}, (table) => ({
  serverIdx: index("metrics_server_idx").on(table.serverId),
  timestampIdx: index("metrics_timestamp_idx").on(table.timestamp),
  serverTimestampIdx: index("metrics_server_timestamp_idx").on(table.serverId, table.timestamp),
}));

export const insertMetricSchema = createInsertSchema(metrics).omit({
  id: true,
  timestamp: true,
  serverId: true,
}).extend({
  cpuUsage: z.number().min(0).max(100).optional(),
  cpuCores: z.number().int().min(0).max(65536).optional(),
  loadAverage: z.union([
    z.string().max(64),
    z.number().min(0),
  ]).optional(),
  ramUsed: z.number().int().min(0).optional(),
  ramTotal: z.number().int().min(0).optional(),
  diskUsed: z.number().int().min(0).optional(),
  diskTotal: z.number().int().min(0).optional(),
  networkRx: z.number().int().min(0).optional(),
  networkTx: z.number().int().min(0).optional(),
  uptime: z.number().int().min(0).optional(),
  processes: z.number().int().min(0).max(1_000_000).optional(),
  dockerContainersTotal: z.number().int().min(0).optional(),
  dockerContainersRunning: z.number().int().min(0).optional(),
  dockerContainersStopped: z.number().int().min(0).optional(),
  dockerCpuUsageTotal: z.number().min(0).optional(),
  dockerRamUsageTotal: z.number().int().min(0).optional(),
  diskReadBytes: z.number().int().nonnegative().optional(),
  diskWriteBytes: z.number().int().nonnegative().optional(),
  cpuTemperature: z.number().min(-273).max(200).nullish(),
  processMetrics: z.array(z.object({
    pid: z.number().nullable(),
    name: z.string(),
    user: z.string().optional(),
    cpu: z.number(),
    memory: z.number().optional(),
    memoryRss: z.number().optional(),
    memoryVms: z.number().optional(),
    ram: z.number(),
    status: z.string(),
    started: z.string().nullable().optional(),
    command: z.string().optional(),
    ppid: z.number().nullable().optional(),
    threads: z.number().optional(),
    nice: z.number().nullable().optional(),
    fds: z.number().optional()
  })).optional(),
});

export type InsertMetric = z.infer<typeof insertMetricSchema>;
export type Metric = typeof metrics.$inferSelect;

export const triggers = pgTable("triggers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  serverId: varchar("server_id").notNull().references(() => servers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  metricType: text("metric_type").notNull(),
  condition: text("condition").notNull(),
  threshold: integer("threshold").notNull(),
  duration: integer("duration").notNull().default(0),
  enabled: boolean("enabled").notNull().default(true),
  telegramEnabled: boolean("telegram_enabled").notNull().default(false),
  schedule: varchar("schedule"),
  recoveryNotification: boolean("recovery_notification").notNull().default(false),
  snoozedUntil: timestamp("snoozed_until"),
  escalationInterval: integer("escalation_interval").default(0),
  lastAlertSent: timestamp("last_alert_sent"),
  processName: text("process_name"),
  dockerContainerId: text("docker_container_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  serverIdx: index("triggers_server_idx").on(table.serverId),
}));

const baseTriggerSchema = createInsertSchema(triggers).omit({
  id: true,
  createdAt: true,
  snoozedUntil: true,
  lastAlertSent: true,
}).extend({
  enabled: z.boolean().optional(),
  telegramEnabled: z.boolean().optional(),
  schedule: z.string().nullable().optional(),
  recoveryNotification: z.boolean().optional(),
  escalationInterval: z.number().int().min(0).optional(),
  processName: z.string().nullable().optional(),
  dockerContainerId: z.string().nullable().optional(),
});

export const insertTriggerSchema = baseTriggerSchema
  .refine(
    (data) => {
      if (data.metricType === "process") {
        return !!data.processName && data.processName.trim().length > 0;
      }
      return true;
    },
    {
      message: "Process name is required for process triggers",
      path: ["processName"],
    }
  )
  .refine(
    (data) => {
      if (data.metricType === "docker") {
        return !!data.dockerContainerId && data.dockerContainerId.trim().length > 0;
      }
      return true;
    },
    {
      message: "Docker container ID is required for docker triggers",
      path: ["dockerContainerId"],
    }
  );

export const updateTriggerSchema = baseTriggerSchema.partial().extend({
  snoozedUntil: z.union([z.string().datetime(), z.date(), z.null()]).optional(),
  lastAlertSent: z.union([z.string().datetime(), z.date(), z.null()]).optional(),
})
  .refine(
    (data) => {
      if (data.metricType === "process") {
        return !!data.processName && data.processName.trim().length > 0;
      }
      return true;
    },
    {
      message: "Process name is required for process triggers",
      path: ["processName"],
    }
  )
  .refine(
    (data) => {
      if (data.metricType === "docker") {
        return !!data.dockerContainerId && data.dockerContainerId.trim().length > 0;
      }
      return true;
    },
    {
      message: "Docker container ID is required for docker triggers",
      path: ["dockerContainerId"],
    }
  );

export type InsertTrigger = z.infer<typeof insertTriggerSchema>;
export type UpdateTrigger = z.infer<typeof updateTriggerSchema>;
export type Trigger = typeof triggers.$inferSelect;

export const alertHistory = pgTable("alert_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  serverId: varchar("server_id").notNull().references(() => servers.id, { onDelete: "cascade" }),
  triggerId: varchar("trigger_id").notNull().references(() => triggers.id, { onDelete: "cascade" }),
  triggerName: text("trigger_name").notNull(),
  metricType: text("metric_type").notNull(),
  condition: text("condition").notNull(),
  threshold: integer("threshold").notNull(),
  currentValue: integer("current_value").notNull(),
  firedAt: timestamp("fired_at").notNull().defaultNow(),
  resolvedAt: timestamp("resolved_at"),
}, (table) => ({
  serverIdx: index("alert_history_server_idx").on(table.serverId),
  firedAtIdx: index("alert_history_fired_at_idx").on(table.firedAt),
}));

export const insertAlertHistorySchema = createInsertSchema(alertHistory).omit({
  id: true,
  firedAt: true,
  resolvedAt: true,
}).extend({
  resolvedAt: z.union([z.string().datetime(), z.date(), z.null()]).optional(),
});

export type InsertAlertHistory = z.infer<typeof insertAlertHistorySchema>;
export type AlertHistory = typeof alertHistory.$inferSelect;

export const dashboardWidgets = pgTable("dashboard_widgets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  type: text("type").notNull(),
  config: text("config").notNull().default("{}"),
  position: text("position").notNull().default("{}"),
  size: text("size").notNull().default("{}"),
  order: integer("order").notNull().default(0),
  colorTheme: text("color_theme"),
  visibleMetrics: jsonb("visible_metrics").$type<string[]>(),
  refreshInterval: integer("refresh_interval"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  userIdx: index("dashboard_widgets_user_idx").on(table.userId),
  orderIdx: index("dashboard_widgets_order_idx").on(table.order),
}));

export const insertDashboardWidgetSchema = createInsertSchema(dashboardWidgets).omit({
  id: true,
  createdAt: true,
}).extend({
  config: z.string().optional(),
  position: z.string().optional(),
  size: z.string().optional(),
  order: z.number().int().optional(),
  colorTheme: z.string().nullable().optional(),
  visibleMetrics: z.array(z.string()).nullable().optional(),
  refreshInterval: z.number().int().min(5).max(300).nullable().optional(),
});

export const updateDashboardWidgetSchema = insertDashboardWidgetSchema.partial();

export type InsertDashboardWidget = z.infer<typeof insertDashboardWidgetSchema>;
export type UpdateDashboardWidget = z.infer<typeof updateDashboardWidgetSchema>;
export type DashboardWidget = typeof dashboardWidgets.$inferSelect;

export const reminders = pgTable("reminders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  triggerDate: timestamp("trigger_date").notNull(),
  repeat: text("repeat").notNull().default("none"),
  linkedNoteId: varchar("linked_note_id").references(() => notes.id, { onDelete: "set null" }),
  telegramEnabled: boolean("telegram_enabled").notNull().default(false),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  userIdx: index("reminders_user_idx").on(table.userId),
  triggerDateIdx: index("reminders_trigger_date_idx").on(table.triggerDate),
  linkedNoteIdx: index("reminders_linked_note_idx").on(table.linkedNoteId),
}));

export const insertReminderSchema = createInsertSchema(reminders).omit({
  id: true,
  createdAt: true,
}).extend({
  triggerDate: z.union([z.string(), z.date()]),
  repeat: z.enum(["none", "daily", "weekly", "monthly"]).optional(),
  linkedNoteId: z.string().nullable().optional(),
  telegramEnabled: z.boolean().optional(),
  enabled: z.boolean().optional(),
});

export const updateReminderSchema = insertReminderSchema.partial();

export type InsertReminder = z.infer<typeof insertReminderSchema>;
export type UpdateReminder = z.infer<typeof updateReminderSchema>;
export type Reminder = typeof reminders.$inferSelect;

export const telegramSettings = pgTable("telegram_settings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  chatId: text("chat_id").notNull(),
  botToken: text("bot_token").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  userIdx: index("telegram_settings_user_idx").on(table.userId),
}));

export const insertTelegramSettingsSchema = createInsertSchema(telegramSettings).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const updateTelegramSettingsSchema = insertTelegramSettingsSchema.partial();

export type InsertTelegramSettings = z.infer<typeof insertTelegramSettingsSchema>;
export type UpdateTelegramSettings = z.infer<typeof updateTelegramSettingsSchema>;
export type TelegramSettings = typeof telegramSettings.$inferSelect;


export interface MetricAggregates {
  min: number;
  max: number;
  avg: number;
}

export interface Aggregates {
  cpu: MetricAggregates;
  ram: MetricAggregates;
  disk: MetricAggregates;
}

export interface ServerUptime {
  uptime: number;
}

export interface ResourceSaturation {
  low: number;
  medium: number;
  high: number;
  critical: number;
}

export interface NetworkStats {
  totalRxBytes: number;
  totalTxBytes: number;
  avgRxPerSecond: number;
  avgTxPerSecond: number;
  peakRxPerSecond: number;
  peakTxPerSecond: number;
}

export interface ExtendedAnalytics {
  cpuSaturation: ResourceSaturation;
  ramSaturation: ResourceSaturation;
  diskGrowthMBPerDay: number | null;
  totalAlerts: number;
  networkStats: NetworkStats;
}

export type TopProblematicServer = Server & {
  alertCount: number;
};

export const topProblematicQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional().default(10),
  period: z.enum(['7d', '30d']).optional().default('7d'),
});

export interface HeatmapBucket {
  day: string;
  hour: number;
  value: number;
}

export interface HeatmapResponse {
  serverId: string;
  metric: string;
  buckets: HeatmapBucket[];
}

export const heatmapQuerySchema = z.object({
  metric: z.enum(['cpu', 'ram', 'disk']).optional().default('cpu'),
  days: z.coerce.number().int().min(1).max(90).optional().default(7),
});

export const agentRegisterSchema = z.object({
  hostname: z.string(),
  internalIp: z.string().optional(),
  externalIp: z.string().optional(),
  osInfo: z.string(),
  cpuCores: z.number().int().positive(),
  ramTotal: z.number().int().positive(),
  diskTotal: z.number().int().positive(),
  architecture: z.string(),
  agentVersion: z.string(),
});

export type AgentRegisterData = z.infer<typeof agentRegisterSchema>;

export const cronJobs = pgTable("cron_jobs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  serverId: varchar("server_id").notNull().references(() => servers.id, { onDelete: "cascade" }),
  schedule: text("schedule").notNull(),
  humanSchedule: text("human_schedule").notNull(),
  command: text("command").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  user: text("user").notNull().default("root"),
  comment: text("comment").notNull().default(""),
  lastRun: timestamp("last_run"),
  lastStatus: text("last_status"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  serverIdx: index("cron_jobs_server_idx").on(table.serverId),
}));

export const insertCronJobSchema = createInsertSchema(cronJobs).omit({
  id: true,
  createdAt: true,
}).extend({
  enabled: z.boolean().optional(),
  user: z.string().optional(),
  comment: z.string().optional(),
  lastRun: z.union([z.string(), z.date(), z.null()]).optional(),
  lastStatus: z.string().nullable().optional(),
});

export const updateCronJobSchema = insertCronJobSchema.partial();

export type InsertCronJob = z.infer<typeof insertCronJobSchema>;
export type UpdateCronJob = z.infer<typeof updateCronJobSchema>;
export type CronJob = typeof cronJobs.$inferSelect;

export const services = pgTable("services", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  serverId: varchar("server_id").notNull().references(() => servers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  status: text("status").notNull(),
  enabled: boolean("enabled").notNull().default(false),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  serverIdx: index("services_server_idx").on(table.serverId),
}));

export const insertServiceSchema = createInsertSchema(services).omit({
  id: true,
  updatedAt: true,
}).extend({
  enabled: z.boolean().optional(),
});

export const updateServiceSchema = insertServiceSchema.partial();

export type InsertService = z.infer<typeof insertServiceSchema>;
export type UpdateService = z.infer<typeof updateServiceSchema>;
export type Service = typeof services.$inferSelect;

export const commandHistory = pgTable("command_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  serverId: varchar("server_id").notNull().references(() => servers.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull(),
  commandType: text("command_type").notNull(),
  action: text("action").notNull(),
  params: jsonb("params"),
  success: boolean("success").notNull(),
  result: jsonb("result"),
  error: text("error"),
  executedAt: timestamp("executed_at").notNull().defaultNow(),
}, (table) => ({
  serverIdx: index("command_history_server_idx").on(table.serverId),
  userIdx: index("command_history_user_idx").on(table.userId),
  executedAtIdx: index("command_history_executed_at_idx").on(table.executedAt),
}));

export const insertCommandHistorySchema = createInsertSchema(commandHistory).omit({
  id: true,
  executedAt: true,
}).extend({
  params: z.record(z.any()).optional(),
  result: z.record(z.any()).optional(),
  error: z.string().nullable().optional(),
});

export type InsertCommandHistory = z.infer<typeof insertCommandHistorySchema>;
export type CommandHistory = typeof commandHistory.$inferSelect;

export const serverLogs = pgTable("server_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  serverId: varchar("server_id").notNull().references(() => servers.id, { onDelete: "cascade" }),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
  level: text("level").notNull(),
  source: text("source").notNull(),
  message: text("message").notNull(),
}, (table) => ({
  serverIdx: index("server_logs_server_idx").on(table.serverId),
  timestampIdx: index("server_logs_timestamp_idx").on(table.timestamp),
  levelIdx: index("server_logs_level_idx").on(table.level),
}));

export const insertServerLogSchema = createInsertSchema(serverLogs).omit({
  id: true,
  timestamp: true,
});

export type InsertServerLog = z.infer<typeof insertServerLogSchema>;
export type ServerLog = typeof serverLogs.$inferSelect;

export const serverPorts = pgTable("server_ports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  serverId: varchar("server_id").notNull().references(() => servers.id, { onDelete: "cascade" }),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
  port: integer("port").notNull(),
  protocol: text("protocol").notNull(),
  state: text("state").notNull(),
  process: text("process"),
}, (table) => ({
  serverIdx: index("server_ports_server_idx").on(table.serverId),
  timestampIdx: index("server_ports_timestamp_idx").on(table.timestamp),
  portIdx: index("server_ports_port_idx").on(table.port),
}));

export const insertServerPortSchema = createInsertSchema(serverPorts).omit({
  id: true,
  timestamp: true,
}).extend({
  process: z.string().nullable().optional(),
});

export type InsertServerPort = z.infer<typeof insertServerPortSchema>;
export type ServerPort = typeof serverPorts.$inferSelect;

export const serverConnections = pgTable("server_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  serverId: varchar("server_id").notNull().references(() => servers.id, { onDelete: "cascade" }),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
  localAddress: text("local_address").notNull(),
  localPort: integer("local_port").notNull(),
  remoteAddress: text("remote_address").notNull(),
  remotePort: integer("remote_port").notNull(),
  state: text("state").notNull(),
  process: text("process"),
}, (table) => ({
  serverIdx: index("server_connections_server_idx").on(table.serverId),
  timestampIdx: index("server_connections_timestamp_idx").on(table.timestamp),
  stateIdx: index("server_connections_state_idx").on(table.state),
}));

export const insertServerConnectionSchema = createInsertSchema(serverConnections).omit({
  id: true,
  timestamp: true,
}).extend({
  process: z.string().nullable().optional(),
});

export type InsertServerConnection = z.infer<typeof insertServerConnectionSchema>;
export type ServerConnection = typeof serverConnections.$inferSelect;

export const backupStatus = pgTable("backup_status", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  serverId: varchar("server_id").notNull().references(() => servers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  lastBackup: timestamp("last_backup"),
  nextBackup: timestamp("next_backup"),
  status: text("status").notNull(),
  size: bigint("size", { mode: "number" }),
  location: text("location").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => ({
  serverIdx: index("backup_status_server_idx").on(table.serverId),
  statusIdx: index("backup_status_status_idx").on(table.status),
}));

export const insertBackupStatusSchema = createInsertSchema(backupStatus).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  lastBackup: z.union([z.string().datetime(), z.date(), z.null()]).optional(),
  nextBackup: z.union([z.string().datetime(), z.date(), z.null()]).optional(),
  size: z.number().int().nonnegative().nullable().optional(),
});

export const updateBackupStatusSchema = insertBackupStatusSchema.partial();

export type InsertBackupStatus = z.infer<typeof insertBackupStatusSchema>;
export type UpdateBackupStatus = z.infer<typeof updateBackupStatusSchema>;
export type BackupStatus = typeof backupStatus.$inferSelect;

export const scripts = pgTable("scripts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  content: text("content").notNull(),
  isPublic: boolean("is_public").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertScriptSchema = createInsertSchema(scripts).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const updateScriptSchema = insertScriptSchema.partial();

export type Script = typeof scripts.$inferSelect;
export type InsertScript = z.infer<typeof insertScriptSchema>;
export type UpdateScript = z.infer<typeof updateScriptSchema>;

export const aggregatedMetrics = pgTable("aggregated_metrics", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  serverId: varchar("server_id").notNull().references(() => servers.id, { onDelete: "cascade" }),
  
  periodType: text("period_type").notNull(),
  periodStart: timestamp("period_start").notNull(),
  periodEnd: timestamp("period_end").notNull(),
  
  cpuAvg: real("cpu_avg").notNull(),
  cpuMin: real("cpu_min").notNull(),
  cpuMax: real("cpu_max").notNull(),
  
  ramAvg: bigint("ram_avg", { mode: "number" }).notNull(),
  ramMin: bigint("ram_min", { mode: "number" }).notNull(),
  ramMax: bigint("ram_max", { mode: "number" }).notNull(),
  
  diskAvg: bigint("disk_avg", { mode: "number" }).notNull(),
  diskMin: bigint("disk_min", { mode: "number" }).notNull(),
  diskMax: bigint("disk_max", { mode: "number" }).notNull(),
  
  networkRxTotal: bigint("network_rx_total", { mode: "number" }).notNull(),
  networkTxTotal: bigint("network_tx_total", { mode: "number" }).notNull(),
  
  sampleCount: integer("sample_count").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  serverPeriodIdx: index("aggregated_metrics_server_period_idx").on(
    table.serverId, 
    table.periodType, 
    table.periodStart
  ),
}));

export const insertAggregatedMetricSchema = createInsertSchema(aggregatedMetrics).omit({
  id: true,
  createdAt: true,
});

export type InsertAggregatedMetric = z.infer<typeof insertAggregatedMetricSchema>;
export type AggregatedMetric = typeof aggregatedMetrics.$inferSelect;

export const auditLogs = pgTable("audit_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull(),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: varchar("entity_id"),
  changes: text("changes"),
  ip: text("ip"),
  userAgent: text("user_agent"),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
}, (table) => ({
  userIdx: index("audit_logs_user_idx").on(table.userId),
  entityIdx: index("audit_logs_entity_idx").on(table.entity),
  timestampIdx: index("audit_logs_timestamp_idx").on(table.timestamp),
}));

export const insertAuditLogSchema = createInsertSchema(auditLogs).omit({
  id: true,
  timestamp: true,
});

export type InsertAuditLog = z.infer<typeof insertAuditLogSchema>;
export type AuditLog = typeof auditLogs.$inferSelect;
