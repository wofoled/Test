import { type User, type InsertUser, type Note, type InsertNote, type UpdateNote, type Category, type InsertCategory, type UpdateCategory, type Site, type InsertSite, type UpdateSite, type SiteCategory, type InsertSiteCategory, type UpdateSiteCategory, type File, type InsertFile, type UpdateFile, type FileCategory, type InsertFileCategory, type UpdateFileCategory, type Server, type InsertServer, type UpdateServer, type Metric, type InsertMetric, type Trigger, type InsertTrigger, type UpdateTrigger, type AlertHistory, type InsertAlertHistory, type DashboardWidget, type InsertDashboardWidget, type UpdateDashboardWidget, type ServerGroup, type InsertServerGroup, type UpdateServerGroup, type ServerTag, type InsertServerTag, type UpdateServerTag, type Reminder, type InsertReminder, type UpdateReminder, type TelegramSettings, type InsertTelegramSettings, type Aggregates, type ServerUptime, type ExtendedAnalytics, type TopProblematicServer, type HeatmapBucket, type Script, type InsertScript, type UpdateScript, type AggregatedMetric, type InsertAggregatedMetric, type AuditLog, type InsertAuditLog } from "@shared/schema";
import { randomUUID } from "crypto";
import fs from "fs/promises";
import { encryptPassword } from "./crypto";

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  ensureDefaultAdmin(hashedPassword: string): Promise<void>;
  
  getNotes(categoryId?: string | null): Promise<Note[]>;
  getNote(id: string): Promise<Note | undefined>;
  createNote(note: InsertNote): Promise<Note>;
  updateNote(id: string, note: UpdateNote): Promise<Note | undefined>;
  deleteNote(id: string): Promise<boolean>;
  setPriorityLevel(id: string, level: number): Promise<Note | undefined>;
  moveNote(noteId: string, categoryId: string | null, order: number): Promise<Note | undefined>;
  
  getCategories(): Promise<Category[]>;
  getCategory(id: string): Promise<Category | undefined>;
  createCategory(category: InsertCategory): Promise<Category>;
  updateCategory(id: string, category: UpdateCategory): Promise<Category | undefined>;
  deleteCategory(id: string): Promise<boolean>;

  getSites(categoryId?: string | null): Promise<Site[]>;
  getSite(id: string): Promise<Site | undefined>;
  createSite(site: InsertSite): Promise<Site>;
  updateSite(id: string, site: UpdateSite): Promise<Site | undefined>;
  deleteSite(id: string): Promise<boolean>;

  getSiteCategories(): Promise<SiteCategory[]>;
  getSiteCategory(id: string): Promise<SiteCategory | undefined>;
  createSiteCategory(category: InsertSiteCategory): Promise<SiteCategory>;
  updateSiteCategory(id: string, category: UpdateSiteCategory): Promise<SiteCategory | undefined>;
  deleteSiteCategory(id: string): Promise<boolean>;

  getFiles(categoryId?: string | null, autoCategory?: string | null): Promise<File[]>;
  getFile(id: string): Promise<File | undefined>;
  createFile(file: InsertFile): Promise<File>;
  updateFile(id: string, file: UpdateFile): Promise<File | undefined>;
  deleteFile(id: string): Promise<boolean>;

  getFileCategories(): Promise<FileCategory[]>;
  getFileCategory(id: string): Promise<FileCategory | undefined>;
  createFileCategory(category: InsertFileCategory): Promise<FileCategory>;
  updateFileCategory(id: string, category: UpdateFileCategory): Promise<FileCategory | undefined>;
  deleteFileCategory(id: string): Promise<boolean>;

  getServers(): Promise<Server[]>;
  getServer(id: string): Promise<Server | undefined>;
  getServerByApiKey(apiKey: string): Promise<Server | undefined>;
  createServer(server: InsertServer): Promise<Server>;
  updateServer(id: string, server: UpdateServer): Promise<Server | undefined>;
  deleteServer(id: string): Promise<boolean>;
  updateServerStatus(id: string, status: string, lastSeen: Date | null): Promise<Server | undefined>;
  updateServerMetadata(id: string, metadata: {
    hostname: string;
    internalIp?: string;
    externalIp?: string;
    osInfo: string;
    cpuCores: number;
    ramTotal: number;
    diskTotal: number;
    architecture: string;
    agentVersion: string;
  }): Promise<Server | undefined>;
  regenerateApiKey(id: string): Promise<Server | undefined>;
  triggerAgentUpdate(serverId: string, version: string): Promise<void>;
  clearPendingUpdate(serverId: string): Promise<void>;

  getMetrics(serverId: string, limit?: number, offset?: number): Promise<Metric[]>;
  getMetricsMultiServer(serverIds: string[], startTime?: Date, endTime?: Date): Promise<Metric[]>;
  getLatestMetric(serverId: string): Promise<Metric | undefined>;
  getLatestMetricsForServers(serverIds: string[]): Promise<Map<string, Metric>>;
  createMetric(serverId: string, metric: InsertMetric): Promise<Metric>;
  deleteOldMetrics(serverId: string, keepCount: number): Promise<number>;
  deleteMetricsByDate(serverId: string, beforeDate: Date): Promise<number>;
  getMetricsAggregates(serverId: string, period: string): Promise<Aggregates>;
  getServerUptime(serverId: string, period: string): Promise<ServerUptime>;
  getExtendedAnalytics(serverId: string, period: string): Promise<ExtendedAnalytics>;
  getHeatmapMetrics(serverId: string, metric: string, startDate: Date, endDate: Date): Promise<HeatmapBucket[]>;

  createAggregatedMetric(data: InsertAggregatedMetric): Promise<AggregatedMetric>;
  getAggregatedMetrics(serverId: string, periodType: string, start: Date, end: Date): Promise<AggregatedMetric[]>;
  getMetricsByDateRange(serverId: string, start: Date, end: Date): Promise<Metric[]>;
  deleteMetricsByDateRange(serverId: string, start: Date, end: Date): Promise<number>;

  getTriggers(serverId: string): Promise<Trigger[]>;
  getTrigger(id: string): Promise<Trigger | undefined>;
  createTrigger(trigger: InsertTrigger): Promise<Trigger>;
  updateTrigger(id: string, trigger: UpdateTrigger): Promise<Trigger | undefined>;
  deleteTrigger(id: string): Promise<boolean>;

  getAlertHistory(serverId: string, limit?: number): Promise<AlertHistory[]>;
  getUnresolvedAlerts(serverId: string): Promise<AlertHistory[]>;
  createAlertHistory(alert: InsertAlertHistory): Promise<AlertHistory>;
  updateAlertHistory(id: string, data: { resolvedAt: Date }): Promise<AlertHistory | undefined>;
  deleteAlertHistoryByDate(beforeDate: Date): Promise<number>;
  deleteAuditLogsByDate(beforeDate: Date): Promise<number>;

  getDashboardWidgets(userId: string): Promise<DashboardWidget[]>;
  getDashboardWidget(id: string): Promise<DashboardWidget | undefined>;
  createDashboardWidget(widget: InsertDashboardWidget): Promise<DashboardWidget>;
  updateDashboardWidget(id: string, widget: UpdateDashboardWidget): Promise<DashboardWidget | undefined>;
  deleteDashboardWidget(id: string): Promise<boolean>;
  reorderDashboardWidgets(widgets: Array<{ id: string; order: number }>): Promise<void>;

  getServerGroups(): Promise<ServerGroup[]>;
  getServerGroup(id: string): Promise<ServerGroup | undefined>;
  createServerGroup(group: InsertServerGroup): Promise<ServerGroup>;
  updateServerGroup(id: string, group: UpdateServerGroup): Promise<ServerGroup | undefined>;
  deleteServerGroup(id: string): Promise<boolean>;

  getServerTags(serverId: string): Promise<ServerTag[]>;
  getAllServerTags(): Promise<ServerTag[]>;
  getAllTags(): Promise<string[]>;
  createServerTag(tag: InsertServerTag): Promise<ServerTag>;
  deleteServerTag(id: string): Promise<boolean>;

  getReminders(userId: string): Promise<Reminder[]>;
  getReminder(id: string): Promise<Reminder | undefined>;
  getRemindersByNote(noteId: string): Promise<Reminder[]>;
  getDueReminders(): Promise<Reminder[]>;
  createReminder(reminder: InsertReminder): Promise<Reminder>;
  updateReminder(id: string, reminder: UpdateReminder): Promise<Reminder | undefined>;
  deleteReminder(id: string): Promise<boolean>;

  getTelegramSettings(userId: string): Promise<TelegramSettings | undefined>;
  getFirstTelegramSettings(): Promise<TelegramSettings | undefined>;
  saveTelegramSettings(userId: string, settings: InsertTelegramSettings): Promise<TelegramSettings>;
  deleteTelegramSettings(userId: string): Promise<boolean>;

  copyTriggersToGroup(sourceServerId: string, targetGroupId: string): Promise<void>;

  getTopProblematicServers(limit: number, period: string): Promise<TopProblematicServer[]>;

  createScript(data: InsertScript): Promise<Script>;
  getScripts(): Promise<Script[]>;
  getScript(id: string): Promise<Script | undefined>;
  updateScript(id: string, data: UpdateScript): Promise<Script>;
  deleteScript(id: string): Promise<void>;

  createAuditLog(log: InsertAuditLog): Promise<AuditLog>;
  getAuditLogs(filters?: { userId?: string; entity?: string; limit?: number; offset?: number }): Promise<AuditLog[]>;
}

export class MemStorage implements IStorage {
  private users: Map<string, User>;
  private notes: Map<string, Note>;
  private categories: Map<string, Category>;
  private sites: Map<string, Site>;
  private siteCategories: Map<string, SiteCategory>;
  private files: Map<string, File>;
  private fileCategories: Map<string, FileCategory>;
  private servers: Map<string, Server>;
  private metrics: Map<string, Metric>;
  private aggregatedMetrics: Map<string, AggregatedMetric>;
  private triggers: Map<string, Trigger>;
  private alertHistory: Map<string, AlertHistory>;
  private dashboardWidgets: Map<string, DashboardWidget>;
  private serverGroups: Map<string, ServerGroup>;
  private serverTags: Map<string, ServerTag>;
  private reminders: Map<string, Reminder>;
  private telegramSettingsMap: Map<string, TelegramSettings>;
  private scripts: Map<string, Script>;
  private auditLogs: Map<string, AuditLog>;

  constructor() {
    this.users = new Map();
    this.notes = new Map();
    this.categories = new Map();
    this.sites = new Map();
    this.siteCategories = new Map();
    this.files = new Map();
    this.fileCategories = new Map();
    this.servers = new Map();
    this.metrics = new Map();
    this.aggregatedMetrics = new Map();
    this.triggers = new Map();
    this.alertHistory = new Map();
    this.dashboardWidgets = new Map();
    this.serverGroups = new Map();
    this.serverTags = new Map();
    this.reminders = new Map();
    this.telegramSettingsMap = new Map();
    this.scripts = new Map();
    this.auditLogs = new Map();
  }

  async getUser(id: string): Promise<User | undefined> {
    return this.users.get(id);
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const id = randomUUID();
    const user: User = { ...insertUser, id };
    this.users.set(id, user);
    return user;
  }

  async ensureDefaultAdmin(hashedPassword: string): Promise<void> {
    // Single user system - ensure at least one user exists
    if (this.users.size === 0) {
      await this.createUser({
        password: hashedPassword,
      });
    }
  }

  async getNotes(categoryId?: string | null): Promise<Note[]> {
    let notesList = Array.from(this.notes.values());
    
    if (categoryId !== undefined) {
      notesList = notesList.filter(note => note.categoryId === categoryId);
    }
    
    return notesList.sort((a, b) => {
      if (a.priorityLevel !== b.priorityLevel) {
        return b.priorityLevel - a.priorityLevel;
      }
      if (a.order !== b.order) {
        return b.order - a.order;
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }

  async getNote(id: string): Promise<Note | undefined> {
    return this.notes.get(id);
  }

  async createNote(insertNote: InsertNote): Promise<Note> {
    const id = randomUUID();
    const now = new Date();
    
    const categoryNotes = Array.from(this.notes.values())
      .filter(n => n.categoryId === (insertNote.categoryId || null));
    const maxOrder = categoryNotes.length > 0 
      ? Math.max(...categoryNotes.map(n => n.order)) 
      : -1;
    
    const reminderDate = insertNote.reminderDate 
      ? (typeof insertNote.reminderDate === 'string' ? new Date(insertNote.reminderDate) : insertNote.reminderDate)
      : null;
    
    const note: Note = {
      id,
      title: insertNote.title,
      content: insertNote.content ?? "",
      categoryId: insertNote.categoryId || null,
      createdAt: now,
      updatedAt: now,
      priorityLevel: 0,
      reminderDate,
      order: maxOrder + 1,
    };
    this.notes.set(id, note);
    return note;
  }

  async updateNote(id: string, updateData: UpdateNote): Promise<Note | undefined> {
    const existingNote = this.notes.get(id);
    if (!existingNote) return undefined;

    const reminderDate = updateData.reminderDate !== undefined
      ? (updateData.reminderDate === null ? null : (typeof updateData.reminderDate === 'string' ? new Date(updateData.reminderDate) : updateData.reminderDate))
      : existingNote.reminderDate;

    const updatedNote: Note = {
      ...existingNote,
      ...(updateData.title !== undefined && { title: updateData.title }),
      ...(updateData.content !== undefined && { content: updateData.content }),
      ...(updateData.categoryId !== undefined && { categoryId: updateData.categoryId }),
      reminderDate,
      updatedAt: new Date(),
    };
    this.notes.set(id, updatedNote);
    return updatedNote;
  }

  async deleteNote(id: string): Promise<boolean> {
    return this.notes.delete(id);
  }

  async setPriorityLevel(id: string, level: number): Promise<Note | undefined> {
    const existingNote = this.notes.get(id);
    if (!existingNote) return undefined;

    const updatedNote: Note = {
      ...existingNote,
      priorityLevel: level,
      updatedAt: new Date(),
    };
    this.notes.set(id, updatedNote);
    return updatedNote;
  }

  async moveNote(noteId: string, categoryId: string | null, order: number): Promise<Note | undefined> {
    const existingNote = this.notes.get(noteId);
    if (!existingNote) return undefined;

    const oldCategoryId = existingNote.categoryId;

    if (oldCategoryId !== categoryId) {
      const oldCategoryNotes = Array.from(this.notes.values())
        .filter(n => n.id !== noteId && n.categoryId === oldCategoryId)
        .sort((a, b) => a.order - b.order);
      
      oldCategoryNotes.forEach((note, index) => {
        this.notes.set(note.id, { ...note, order: index });
      });

      const newCategoryNotes = Array.from(this.notes.values())
        .filter(n => n.id !== noteId && n.categoryId === categoryId)
        .sort((a, b) => a.order - b.order);
      
      newCategoryNotes.forEach((note, index) => {
        this.notes.set(note.id, { ...note, order: index });
      });
      
      const newOrder = newCategoryNotes.length;

      const updatedNote: Note = {
        ...existingNote,
        categoryId,
        order: newOrder,
        updatedAt: new Date(),
      };
      this.notes.set(noteId, updatedNote);
    }

    return this.notes.get(noteId);
  }

  async getCategories(): Promise<Category[]> {
    return Array.from(this.categories.values()).sort((a, b) => a.order - b.order);
  }

  async getCategory(id: string): Promise<Category | undefined> {
    return this.categories.get(id);
  }

  async createCategory(insertCategory: InsertCategory): Promise<Category> {
    const id = randomUUID();
    const categoriesList = Array.from(this.categories.values());
    const maxOrder = categoriesList.length > 0 
      ? Math.max(...categoriesList.map(c => c.order)) 
      : -1;
    
    const category: Category = {
      id,
      name: insertCategory.name,
      color: insertCategory.color || "#3b82f6",
      password: insertCategory.password || null,
      order: maxOrder + 1,
      createdAt: new Date(),
    };
    this.categories.set(id, category);
    return category;
  }

  async updateCategory(id: string, updateData: UpdateCategory): Promise<Category | undefined> {
    const existingCategory = this.categories.get(id);
    if (!existingCategory) return undefined;

    const updatedCategory: Category = {
      ...existingCategory,
      ...(updateData.name !== undefined && { name: updateData.name }),
      ...(updateData.color !== undefined && { color: updateData.color }),
      ...(updateData.password !== undefined && { password: updateData.password || null }),
    };
    this.categories.set(id, updatedCategory);
    return updatedCategory;
  }

  async deleteCategory(id: string): Promise<boolean> {
    Array.from(this.notes.values())
      .filter(note => note.categoryId === id)
      .forEach(note => {
        this.notes.set(note.id, { ...note, categoryId: null });
      });
    
    return this.categories.delete(id);
  }

  async getSites(categoryId?: string | null): Promise<Site[]> {
    let sitesList = Array.from(this.sites.values());
    
    if (categoryId !== undefined) {
      sitesList = sitesList.filter(site => site.categoryId === categoryId);
    }
    
    return sitesList.sort((a, b) => {
      if (a.order !== b.order) {
        return b.order - a.order;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }

  async getSite(id: string): Promise<Site | undefined> {
    return this.sites.get(id);
  }

  async createSite(insertSite: InsertSite): Promise<Site> {
    const id = randomUUID();
    const now = new Date();
    
    const categorySites = Array.from(this.sites.values())
      .filter(s => s.categoryId === (insertSite.categoryId || null));
    const maxOrder = categorySites.length > 0 
      ? Math.max(...categorySites.map(s => s.order)) 
      : -1;
    
    const site: Site = {
      id,
      title: insertSite.title,
      url: insertSite.url,
      username: insertSite.username || "",
      password: insertSite.password || "",
      comment: insertSite.comment || "",
      importance: insertSite.importance ?? 0,
      categoryId: insertSite.categoryId || null,
      createdAt: now,
      order: maxOrder + 1,
    };
    this.sites.set(id, site);
    return site;
  }

  async updateSite(id: string, updateData: UpdateSite): Promise<Site | undefined> {
    const existingSite = this.sites.get(id);
    if (!existingSite) return undefined;

    const updatedSite: Site = {
      ...existingSite,
      ...(updateData.title !== undefined && { title: updateData.title }),
      ...(updateData.url !== undefined && { url: updateData.url }),
      ...(updateData.username !== undefined && { username: updateData.username }),
      ...(updateData.password !== undefined && { password: updateData.password }),
      ...(updateData.comment !== undefined && { comment: updateData.comment }),
      ...(updateData.importance !== undefined && { importance: updateData.importance }),
      ...(updateData.categoryId !== undefined && { categoryId: updateData.categoryId }),
    };
    this.sites.set(id, updatedSite);
    return updatedSite;
  }

  async deleteSite(id: string): Promise<boolean> {
    return this.sites.delete(id);
  }

  async getSiteCategories(): Promise<SiteCategory[]> {
    return Array.from(this.siteCategories.values()).sort((a, b) => a.order - b.order);
  }

  async getSiteCategory(id: string): Promise<SiteCategory | undefined> {
    return this.siteCategories.get(id);
  }

  async createSiteCategory(insertCategory: InsertSiteCategory): Promise<SiteCategory> {
    const id = randomUUID();
    const categoriesList = Array.from(this.siteCategories.values());
    const maxOrder = categoriesList.length > 0 
      ? Math.max(...categoriesList.map(c => c.order)) 
      : -1;
    
    const category: SiteCategory = {
      id,
      name: insertCategory.name,
      color: insertCategory.color || "#3b82f6",
      password: insertCategory.password || null,
      order: maxOrder + 1,
      createdAt: new Date(),
    };
    this.siteCategories.set(id, category);
    return category;
  }

  async updateSiteCategory(id: string, updateData: UpdateSiteCategory): Promise<SiteCategory | undefined> {
    const existingCategory = this.siteCategories.get(id);
    if (!existingCategory) return undefined;

    const updatedCategory: SiteCategory = {
      ...existingCategory,
      ...(updateData.name !== undefined && { name: updateData.name }),
      ...(updateData.color !== undefined && { color: updateData.color }),
      ...(updateData.password !== undefined && { password: updateData.password || null }),
    };
    this.siteCategories.set(id, updatedCategory);
    return updatedCategory;
  }

  async deleteSiteCategory(id: string): Promise<boolean> {
    Array.from(this.sites.values())
      .filter(site => site.categoryId === id)
      .forEach(site => {
        this.sites.set(site.id, { ...site, categoryId: null });
      });
    
    return this.siteCategories.delete(id);
  }

  async getFiles(categoryId?: string | null, autoCategory?: string | null): Promise<File[]> {
    let filesList = Array.from(this.files.values());
    
    if (categoryId !== undefined) {
      filesList = filesList.filter(file => file.categoryId === categoryId);
    }
    
    if (autoCategory !== undefined) {
      filesList = filesList.filter(file => file.autoCategory === autoCategory);
    }
    
    return filesList.sort((a, b) => {
      return new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime();
    });
  }

  async getFile(id: string): Promise<File | undefined> {
    return this.files.get(id);
  }

  async createFile(insertFile: InsertFile): Promise<File> {
    const id = randomUUID();
    const now = new Date();
    
    const file: File = {
      id,
      name: insertFile.name,
      size: insertFile.size,
      type: insertFile.type,
      autoCategory: insertFile.autoCategory || "other",
      filePath: insertFile.filePath,
      categoryId: insertFile.categoryId || null,
      isPublic: insertFile.isPublic ?? false,
      uploadedAt: now,
    };
    this.files.set(id, file);
    return file;
  }

  async updateFile(id: string, updateData: UpdateFile): Promise<File | undefined> {
    const existingFile = this.files.get(id);
    if (!existingFile) return undefined;

    const updatedFile: File = {
      ...existingFile,
      ...(updateData.name !== undefined && { name: updateData.name }),
      ...(updateData.size !== undefined && { size: updateData.size }),
      ...(updateData.type !== undefined && { type: updateData.type }),
      ...(updateData.autoCategory !== undefined && { autoCategory: updateData.autoCategory }),
      ...(updateData.filePath !== undefined && { filePath: updateData.filePath }),
      ...(updateData.categoryId !== undefined && { categoryId: updateData.categoryId }),
    };
    this.files.set(id, updatedFile);
    return updatedFile;
  }

  async deleteFile(id: string): Promise<boolean> {
    const file = this.files.get(id);
    if (!file) return false;

    try {
      await fs.unlink(file.filePath);
    } catch (error) {
      console.error("Failed to delete file from disk:", error);
    }

    return this.files.delete(id);
  }

  async getFileCategories(): Promise<FileCategory[]> {
    return Array.from(this.fileCategories.values()).sort((a, b) => a.order - b.order);
  }

  async getFileCategory(id: string): Promise<FileCategory | undefined> {
    return this.fileCategories.get(id);
  }

  async createFileCategory(insertCategory: InsertFileCategory): Promise<FileCategory> {
    const id = randomUUID();
    const categoriesList = Array.from(this.fileCategories.values());
    const maxOrder = categoriesList.length > 0 
      ? Math.max(...categoriesList.map(c => c.order)) 
      : -1;
    
    const category: FileCategory = {
      id,
      name: insertCategory.name,
      color: insertCategory.color || "#3b82f6",
      password: insertCategory.password || null,
      order: maxOrder + 1,
      createdAt: new Date(),
    };
    this.fileCategories.set(id, category);
    return category;
  }

  async updateFileCategory(id: string, updateData: UpdateFileCategory): Promise<FileCategory | undefined> {
    const existingCategory = this.fileCategories.get(id);
    if (!existingCategory) return undefined;

    const updatedCategory: FileCategory = {
      ...existingCategory,
      ...(updateData.name !== undefined && { name: updateData.name }),
      ...(updateData.color !== undefined && { color: updateData.color }),
      ...(updateData.password !== undefined && { password: updateData.password || null }),
    };
    this.fileCategories.set(id, updatedCategory);
    return updatedCategory;
  }

  async deleteFileCategory(id: string): Promise<boolean> {
    Array.from(this.files.values())
      .filter(file => file.categoryId === id)
      .forEach(file => {
        this.files.set(file.id, { ...file, categoryId: null });
      });
    
    return this.fileCategories.delete(id);
  }

  async getServers(): Promise<Server[]> {
    return Array.from(this.servers.values()).sort((a, b) => 
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  async getServer(id: string): Promise<Server | undefined> {
    return this.servers.get(id);
  }

  async getServerByApiKey(apiKey: string): Promise<Server | undefined> {
    return Array.from(this.servers.values()).find(s => s.apiKey === apiKey);
  }

  async createServer(insertServer: InsertServer): Promise<Server> {
    const id = randomUUID();
    const apiKey = randomUUID().replace(/-/g, '');
    const server: Server = {
      id,
      name: insertServer.name,
      hostname: insertServer.hostname || null,
      apiKey,
      status: "offline",
      lastSeen: null,
      createdAt: new Date(),
      groupId: insertServer.groupId || null,
      internalIp: null,
      externalIp: null,
      osInfo: null,
      cpuCores: null,
      ramTotal: null,
      diskTotal: null,
      architecture: null,
      agentVersion: null,
      pendingUpdate: false,
      pendingUpdateVersion: null,
      pendingUpdateTriggeredAt: null,
    };
    this.servers.set(id, server);
    return server;
  }

  async updateServer(id: string, updateData: UpdateServer): Promise<Server | undefined> {
    const existingServer = this.servers.get(id);
    if (!existingServer) return undefined;

    const updatedServer: Server = {
      ...existingServer,
      ...(updateData.name !== undefined && { name: updateData.name }),
      ...(updateData.hostname !== undefined && { hostname: updateData.hostname }),
      ...(updateData.groupId !== undefined && { groupId: updateData.groupId }),
    };
    this.servers.set(id, updatedServer);
    return updatedServer;
  }

  async deleteServer(id: string): Promise<boolean> {
    Array.from(this.metrics.values())
      .filter(metric => metric.serverId === id)
      .forEach(metric => this.metrics.delete(metric.id));
    
    Array.from(this.triggers.values())
      .filter(trigger => trigger.serverId === id)
      .forEach(trigger => this.triggers.delete(trigger.id));
    
    Array.from(this.serverTags.values())
      .filter(tag => tag.serverId === id)
      .forEach(tag => this.serverTags.delete(tag.id));
    
    return this.servers.delete(id);
  }

  async updateServerStatus(id: string, status: string, lastSeen: Date | null): Promise<Server | undefined> {
    const server = this.servers.get(id);
    if (!server) return undefined;

    const updatedLastSeen = lastSeen && server.lastSeen 
      ? (lastSeen.getTime() > server.lastSeen.getTime() ? lastSeen : server.lastSeen)
      : (lastSeen || server.lastSeen);

    const updatedServer: Server = {
      ...server,
      status,
      lastSeen: updatedLastSeen,
    };
    this.servers.set(id, updatedServer);
    return updatedServer;
  }

  async updateServerMetadata(id: string, metadata: {
    hostname: string;
    internalIp?: string;
    externalIp?: string;
    osInfo: string;
    cpuCores: number;
    ramTotal: number;
    diskTotal: number;
    architecture: string;
    agentVersion: string;
  }): Promise<Server | undefined> {
    const server = this.servers.get(id);
    if (!server) return undefined;

    const updatedServer: Server = {
      ...server,
      ...metadata,
    };
    this.servers.set(id, updatedServer);
    return updatedServer;
  }

  async regenerateApiKey(id: string): Promise<Server | undefined> {
    const server = this.servers.get(id);
    if (!server) return undefined;

    const newApiKey = randomUUID().replace(/-/g, '');
    const updatedServer: Server = {
      ...server,
      apiKey: newApiKey,
    };
    this.servers.set(id, updatedServer);
    return updatedServer;
  }

  async triggerAgentUpdate(serverId: string, version: string): Promise<void> {
    const server = this.servers.get(serverId);
    if (!server) throw new Error("Server not found");

    const updatedServer: Server = {
      ...server,
      pendingUpdate: true,
      pendingUpdateVersion: version,
      pendingUpdateTriggeredAt: new Date(),
    };
    this.servers.set(serverId, updatedServer);
  }

  async clearPendingUpdate(serverId: string): Promise<void> {
    const server = this.servers.get(serverId);
    if (!server) throw new Error("Server not found");

    const updatedServer: Server = {
      ...server,
      pendingUpdate: false,
      pendingUpdateVersion: null,
      pendingUpdateTriggeredAt: null,
    };
    this.servers.set(serverId, updatedServer);
  }

  async getMetrics(serverId: string, limit?: number, offset?: number): Promise<Metric[]> {
    let metricsList = Array.from(this.metrics.values())
      .filter(m => m.serverId === serverId)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    
    const start = offset || 0;
    const end = limit ? start + limit : undefined;
    metricsList = metricsList.slice(start, end);
    
    return metricsList;
  }

  async getMetricsMultiServer(serverIds: string[], startTime?: Date, endTime?: Date): Promise<Metric[]> {
    let metricsList = Array.from(this.metrics.values())
      .filter(m => serverIds.includes(m.serverId));
    
    if (startTime) {
      metricsList = metricsList.filter(m => new Date(m.timestamp) >= startTime);
    }
    
    if (endTime) {
      metricsList = metricsList.filter(m => new Date(m.timestamp) <= endTime);
    }
    
    return metricsList.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  }

  async getLatestMetric(serverId: string): Promise<Metric | undefined> {
    const metrics = await this.getMetrics(serverId, 1);
    return metrics.length > 0 ? metrics[0] : undefined;
  }

  async getLatestMetricsForServers(serverIds: string[]): Promise<Map<string, Metric>> {
    if (serverIds.length === 0) {
      return new Map();
    }

    // Filter and group metrics in a single pass to avoid N+1 problem
    const grouped = new Map<string, Metric>();
    
    for (const metric of Array.from(this.metrics.values())) {
      if (serverIds.includes(metric.serverId)) {
        const existing = grouped.get(metric.serverId);
        if (!existing || new Date(metric.timestamp) > new Date(existing.timestamp)) {
          grouped.set(metric.serverId, metric);
        }
      }
    }
    
    return grouped;
  }

  async createMetric(serverId: string, insertMetric: InsertMetric): Promise<Metric> {
    const id = randomUUID();
    const metric: Metric = {
      id,
      serverId,
      timestamp: new Date(),
      cpuUsage: insertMetric.cpuUsage ?? 0,
      cpuCores: insertMetric.cpuCores ?? 0,
      loadAverage: insertMetric.loadAverage?.toString() ?? "0",
      ramUsed: insertMetric.ramUsed ?? 0,
      ramTotal: insertMetric.ramTotal ?? 0,
      diskUsed: insertMetric.diskUsed ?? 0,
      diskTotal: insertMetric.diskTotal ?? 0,
      networkRx: insertMetric.networkRx ?? 0,
      networkTx: insertMetric.networkTx ?? 0,
      uptime: insertMetric.uptime ?? 0,
      processes: insertMetric.processes ?? 0,
      dockerContainersTotal: insertMetric.dockerContainersTotal ?? 0,
      dockerContainersRunning: insertMetric.dockerContainersRunning ?? 0,
      dockerContainersStopped: insertMetric.dockerContainersStopped ?? 0,
      dockerCpuUsageTotal: insertMetric.dockerCpuUsageTotal ?? 0,
      dockerRamUsageTotal: insertMetric.dockerRamUsageTotal ?? 0,
      diskReadBytes: insertMetric.diskReadBytes ?? null,
      diskWriteBytes: insertMetric.diskWriteBytes ?? null,
      cpuTemperature: insertMetric.cpuTemperature ?? null,
      processMetrics: insertMetric.processMetrics ?? null,
    };
    this.metrics.set(id, metric);
    return metric;
  }

  async deleteOldMetrics(serverId: string, keepCount: number): Promise<number> {
    const metrics = await this.getMetrics(serverId);
    if (metrics.length > keepCount) {
      const toDelete = metrics.slice(keepCount);
      toDelete.forEach(m => this.metrics.delete(m.id));
      return toDelete.length;
    }
    return 0;
  }

  async deleteMetricsByDate(serverId: string, beforeDate: Date): Promise<number> {
    const metricsToDelete = Array.from(this.metrics.values())
      .filter(m => m.serverId === serverId && new Date(m.timestamp) < beforeDate);
    
    metricsToDelete.forEach(m => this.metrics.delete(m.id));
    return metricsToDelete.length;
  }

  async getMetricsAggregates(serverId: string, period: string): Promise<Aggregates> {
    const now = new Date();
    let startTime = new Date();

    switch (period) {
      case "1h":
        startTime = new Date(now.getTime() - 60 * 60 * 1000);
        break;
      case "6h":
        startTime = new Date(now.getTime() - 6 * 60 * 60 * 1000);
        break;
      case "24h":
        startTime = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        break;
      case "7d":
        startTime = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case "30d":
        startTime = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      default:
        startTime = new Date(now.getTime() - 60 * 60 * 1000);
    }

    const metrics = Array.from(this.metrics.values())
      .filter(m => m.serverId === serverId && new Date(m.timestamp) >= startTime)
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    if (metrics.length === 0) {
      return {
        cpu: { min: 0, max: 0, avg: 0 },
        ram: { min: 0, max: 0, avg: 0 },
        disk: { min: 0, max: 0, avg: 0 },
      };
    }

    const cpuValues = metrics.map(m => m.cpuUsage);
    const ramValues = metrics.map(m => Math.round((m.ramUsed / m.ramTotal) * 100));
    const diskValues = metrics.map(m => Math.round((m.diskUsed / m.diskTotal) * 100));

    return {
      cpu: {
        min: Math.min(...cpuValues),
        max: Math.max(...cpuValues),
        avg: Math.round(cpuValues.reduce((a, b) => a + b, 0) / cpuValues.length),
      },
      ram: {
        min: Math.min(...ramValues),
        max: Math.max(...ramValues),
        avg: Math.round(ramValues.reduce((a, b) => a + b, 0) / ramValues.length),
      },
      disk: {
        min: Math.min(...diskValues),
        max: Math.max(...diskValues),
        avg: Math.round(diskValues.reduce((a, b) => a + b, 0) / diskValues.length),
      },
    };
  }

  async getServerUptime(serverId: string, period: string): Promise<ServerUptime> {
    const server = this.servers.get(serverId);
    if (!server) {
      return { uptime: 0 };
    }

    const now = new Date();
    let startTime = new Date();

    switch (period) {
      case "7d":
        startTime = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case "30d":
        startTime = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      default:
        startTime = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    }

    if (server.createdAt && new Date(server.createdAt) > startTime) {
      startTime = new Date(server.createdAt);
    }

    const metrics = Array.from(this.metrics.values())
      .filter(m => m.serverId === serverId && new Date(m.timestamp) >= startTime)
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    if (metrics.length === 0) {
      return { uptime: 0 };
    }

    const DOWNTIME_THRESHOLD_MS = 10 * 60 * 1000;
    const totalPeriod = now.getTime() - startTime.getTime();
    let totalOnlineTime = 0;

    for (let i = 0; i < metrics.length - 1; i++) {
      const currentTime = new Date(metrics[i].timestamp).getTime();
      const nextTime = new Date(metrics[i + 1].timestamp).getTime();
      const gap = nextTime - currentTime;

      if (gap <= DOWNTIME_THRESHOLD_MS) {
        totalOnlineTime += gap;
      }
    }

    const lastMetricTime = new Date(metrics[metrics.length - 1].timestamp).getTime();
    const timeSinceLastMetric = now.getTime() - lastMetricTime;
    
    if (timeSinceLastMetric <= DOWNTIME_THRESHOLD_MS) {
      totalOnlineTime += timeSinceLastMetric;
    }

    const uptimePercent = totalPeriod > 0 ? (totalOnlineTime / totalPeriod) * 100 : 0;
    return { uptime: Math.min(100, Math.max(0, Math.round(uptimePercent * 10) / 10)) };
  }

  async getExtendedAnalytics(serverId: string, period: string): Promise<ExtendedAnalytics> {
    const now = new Date();
    let startTime = new Date();

    switch (period) {
      case "1h":
        startTime = new Date(now.getTime() - 60 * 60 * 1000);
        break;
      case "6h":
        startTime = new Date(now.getTime() - 6 * 60 * 60 * 1000);
        break;
      case "24h":
        startTime = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        break;
      case "7d":
        startTime = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case "30d":
        startTime = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      default:
        startTime = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    }

    const metrics = Array.from(this.metrics.values())
      .filter(m => m.serverId === serverId && new Date(m.timestamp) >= startTime)
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    const alerts = Array.from(this.alertHistory.values())
      .filter(a => a.serverId === serverId && new Date(a.firedAt) >= startTime);

    const cpuSaturation = { low: 0, medium: 0, high: 0, critical: 0 };
    const ramSaturation = { low: 0, medium: 0, high: 0, critical: 0 };
    
    let totalRxBytes = 0;
    let totalTxBytes = 0;
    let peakRxPerSecond = 0;
    let peakTxPerSecond = 0;

    for (const m of metrics) {
      const cpuUsage = m.cpuUsage;
      if (cpuUsage < 50) cpuSaturation.low++;
      else if (cpuUsage < 75) cpuSaturation.medium++;
      else if (cpuUsage < 90) cpuSaturation.high++;
      else cpuSaturation.critical++;

      const ramPercent = m.ramTotal > 0 ? (m.ramUsed / m.ramTotal) * 100 : 0;
      if (ramPercent < 50) ramSaturation.low++;
      else if (ramPercent < 75) ramSaturation.medium++;
      else if (ramPercent < 90) ramSaturation.high++;
      else ramSaturation.critical++;

      totalRxBytes += m.networkRx;
      totalTxBytes += m.networkTx;
      if (m.networkRx > peakRxPerSecond) peakRxPerSecond = m.networkRx;
      if (m.networkTx > peakTxPerSecond) peakTxPerSecond = m.networkTx;
    }

    const totalMetrics = metrics.length;
    if (totalMetrics > 0) {
      const factor = 100 / totalMetrics;
      cpuSaturation.low = Math.round(cpuSaturation.low * factor);
      cpuSaturation.medium = Math.round(cpuSaturation.medium * factor);
      cpuSaturation.high = Math.round(cpuSaturation.high * factor);
      cpuSaturation.critical = Math.round(cpuSaturation.critical * factor);

      ramSaturation.low = Math.round(ramSaturation.low * factor);
      ramSaturation.medium = Math.round(ramSaturation.medium * factor);
      ramSaturation.high = Math.round(ramSaturation.high * factor);
      ramSaturation.critical = Math.round(ramSaturation.critical * factor);
    }

    let diskGrowthMBPerDay: number | null = null;
    if (metrics.length >= 2) {
      const firstMetric = metrics[0];
      const lastMetric = metrics[metrics.length - 1];
      const timeDiff = new Date(lastMetric.timestamp).getTime() - new Date(firstMetric.timestamp).getTime();
      if (timeDiff > 0) {
        const diskDiff = lastMetric.diskUsed - firstMetric.diskUsed;
        const daysElapsed = timeDiff / (1000 * 60 * 60 * 24);
        if (daysElapsed > 0) {
          diskGrowthMBPerDay = Math.round((diskDiff / (1024 * 1024)) / daysElapsed);
        }
      }
    }

    const avgRxPerSecond = totalMetrics > 0 ? Math.round(totalRxBytes / totalMetrics) : 0;
    const avgTxPerSecond = totalMetrics > 0 ? Math.round(totalTxBytes / totalMetrics) : 0;

    return {
      cpuSaturation,
      ramSaturation,
      diskGrowthMBPerDay,
      totalAlerts: alerts.length,
      networkStats: {
        totalRxBytes,
        totalTxBytes,
        avgRxPerSecond,
        avgTxPerSecond,
        peakRxPerSecond,
        peakTxPerSecond,
      },
    };
  }

  async getHeatmapMetrics(serverId: string, metric: string, startDate: Date, endDate: Date): Promise<HeatmapBucket[]> {
    const metricsData = Array.from(this.metrics.values())
      .filter(m => 
        m.serverId === serverId && 
        new Date(m.timestamp) >= startDate && 
        new Date(m.timestamp) <= endDate
      );

    if (metricsData.length === 0) {
      return [];
    }

    const bucketMap = new Map<string, { sum: number; count: number }>();

    for (const m of metricsData) {
      const timestamp = new Date(m.timestamp);
      const day = timestamp.toISOString().split('T')[0];
      const hour = timestamp.getHours();
      const key = `${day}-${hour}`;

      let value = 0;
      switch (metric) {
        case 'cpu':
          value = m.cpuUsage;
          break;
        case 'ram':
          value = m.ramTotal > 0 ? Math.round((m.ramUsed / m.ramTotal) * 100) : 0;
          break;
        case 'disk':
          value = m.diskTotal > 0 ? Math.round((m.diskUsed / m.diskTotal) * 100) : 0;
          break;
      }

      const existing = bucketMap.get(key) || { sum: 0, count: 0 };
      bucketMap.set(key, {
        sum: existing.sum + value,
        count: existing.count + 1,
      });
    }

    const buckets: HeatmapBucket[] = [];
    for (const [key, { sum, count }] of Array.from(bucketMap.entries())) {
      const [day, hourStr] = key.split('-');
      const hour = parseInt(hourStr, 10);
      const value = Math.round(sum / count);
      buckets.push({ day, hour, value });
    }

    buckets.sort((a, b) => {
      if (a.day !== b.day) return a.day.localeCompare(b.day);
      return a.hour - b.hour;
    });

    return buckets;
  }

  async createAggregatedMetric(data: InsertAggregatedMetric): Promise<AggregatedMetric> {
    const id = randomUUID();
    const aggregatedMetric: AggregatedMetric = {
      id,
      serverId: data.serverId,
      periodType: data.periodType,
      periodStart: data.periodStart,
      periodEnd: data.periodEnd,
      cpuAvg: data.cpuAvg,
      cpuMin: data.cpuMin,
      cpuMax: data.cpuMax,
      ramAvg: data.ramAvg,
      ramMin: data.ramMin,
      ramMax: data.ramMax,
      diskAvg: data.diskAvg,
      diskMin: data.diskMin,
      diskMax: data.diskMax,
      networkRxTotal: data.networkRxTotal,
      networkTxTotal: data.networkTxTotal,
      sampleCount: data.sampleCount,
      createdAt: new Date(),
    };
    this.aggregatedMetrics.set(id, aggregatedMetric);
    return aggregatedMetric;
  }

  async getAggregatedMetrics(serverId: string, periodType: string, start: Date, end: Date): Promise<AggregatedMetric[]> {
    return Array.from(this.aggregatedMetrics.values())
      .filter(m => 
        m.serverId === serverId && 
        m.periodType === periodType &&
        new Date(m.periodStart) >= start && 
        new Date(m.periodEnd) <= end
      )
      .sort((a, b) => new Date(a.periodStart).getTime() - new Date(b.periodStart).getTime());
  }

  async getMetricsByDateRange(serverId: string, start: Date, end: Date): Promise<Metric[]> {
    return Array.from(this.metrics.values())
      .filter(m => 
        m.serverId === serverId && 
        new Date(m.timestamp) >= start && 
        new Date(m.timestamp) <= end
      )
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  }

  async deleteMetricsByDateRange(serverId: string, start: Date, end: Date): Promise<number> {
    const metricsToDelete = Array.from(this.metrics.values())
      .filter(m => 
        m.serverId === serverId && 
        new Date(m.timestamp) >= start && 
        new Date(m.timestamp) <= end
      );
    
    metricsToDelete.forEach(m => this.metrics.delete(m.id));
    return metricsToDelete.length;
  }

  async getTriggers(serverId: string): Promise<Trigger[]> {
    return Array.from(this.triggers.values())
      .filter(t => t.serverId === serverId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async getTrigger(id: string): Promise<Trigger | undefined> {
    return this.triggers.get(id);
  }

  async createTrigger(insertTrigger: InsertTrigger): Promise<Trigger> {
    const id = randomUUID();
    const trigger: Trigger = {
      id,
      serverId: insertTrigger.serverId,
      name: insertTrigger.name,
      metricType: insertTrigger.metricType,
      condition: insertTrigger.condition,
      threshold: insertTrigger.threshold,
      duration: insertTrigger.duration ?? 0,
      enabled: insertTrigger.enabled ?? true,
      telegramEnabled: insertTrigger.telegramEnabled ?? false,
      schedule: insertTrigger.schedule ?? null,
      recoveryNotification: insertTrigger.recoveryNotification ?? false,
      snoozedUntil: null,
      escalationInterval: insertTrigger.escalationInterval ?? 0,
      lastAlertSent: null,
      processName: insertTrigger.processName ?? null,
      dockerContainerId: insertTrigger.dockerContainerId ?? null,
      createdAt: new Date(),
    };
    this.triggers.set(id, trigger);
    return trigger;
  }

  async updateTrigger(id: string, updateData: UpdateTrigger): Promise<Trigger | undefined> {
    const existingTrigger = this.triggers.get(id);
    if (!existingTrigger) return undefined;

    const updatedTrigger: Trigger = {
      ...existingTrigger,
      ...(updateData.name !== undefined && { name: updateData.name }),
      ...(updateData.metricType !== undefined && { metricType: updateData.metricType }),
      ...(updateData.condition !== undefined && { condition: updateData.condition }),
      ...(updateData.threshold !== undefined && { threshold: updateData.threshold }),
      ...(updateData.duration !== undefined && { duration: updateData.duration }),
      ...(updateData.enabled !== undefined && { enabled: updateData.enabled }),
      ...(updateData.telegramEnabled !== undefined && { telegramEnabled: updateData.telegramEnabled }),
      ...(updateData.schedule !== undefined && { schedule: updateData.schedule }),
      ...(updateData.recoveryNotification !== undefined && { recoveryNotification: updateData.recoveryNotification }),
      ...(updateData.snoozedUntil !== undefined && { 
        snoozedUntil: updateData.snoozedUntil === null 
          ? null 
          : typeof updateData.snoozedUntil === 'string' 
            ? new Date(updateData.snoozedUntil) 
            : updateData.snoozedUntil 
      }),
      ...(updateData.escalationInterval !== undefined && { escalationInterval: updateData.escalationInterval }),
      ...(updateData.lastAlertSent !== undefined && { 
        lastAlertSent: updateData.lastAlertSent === null 
          ? null 
          : typeof updateData.lastAlertSent === 'string' 
            ? new Date(updateData.lastAlertSent) 
            : updateData.lastAlertSent 
      }),
      ...(updateData.processName !== undefined && { processName: updateData.processName }),
      ...(updateData.dockerContainerId !== undefined && { dockerContainerId: updateData.dockerContainerId }),
    };
    this.triggers.set(id, updatedTrigger);
    return updatedTrigger;
  }

  async deleteTrigger(id: string): Promise<boolean> {
    return this.triggers.delete(id);
  }

  async getAlertHistory(serverId: string, limit?: number): Promise<AlertHistory[]> {
    let alerts = Array.from(this.alertHistory.values())
      .filter(alert => alert.serverId === serverId)
      .sort((a, b) => new Date(b.firedAt).getTime() - new Date(a.firedAt).getTime());
    
    if (limit && limit > 0) {
      alerts = alerts.slice(0, limit);
    }
    
    return alerts;
  }

  async getUnresolvedAlerts(serverId: string): Promise<AlertHistory[]> {
    return Array.from(this.alertHistory.values())
      .filter(alert => alert.serverId === serverId && alert.resolvedAt === null);
  }

  async createAlertHistory(insertAlert: InsertAlertHistory): Promise<AlertHistory> {
    const id = randomUUID();
    const alert: AlertHistory = {
      id,
      serverId: insertAlert.serverId,
      triggerId: insertAlert.triggerId,
      triggerName: insertAlert.triggerName,
      metricType: insertAlert.metricType,
      condition: insertAlert.condition,
      threshold: Math.round(Number(insertAlert.threshold) || 0),
      currentValue: Math.round(Number(insertAlert.currentValue) || 0),
      firedAt: new Date(),
      resolvedAt: null,
    };
    this.alertHistory.set(id, alert);
    return alert;
  }

  async updateAlertHistory(id: string, data: { resolvedAt: Date }): Promise<AlertHistory | undefined> {
    const alert = this.alertHistory.get(id);
    if (!alert) return undefined;
    
    const updated: AlertHistory = {
      ...alert,
      resolvedAt: data.resolvedAt,
    };
    this.alertHistory.set(id, updated);
    return updated;
  }

  async deleteAlertHistoryByDate(beforeDate: Date): Promise<number> {
    const alertsToDelete = Array.from(this.alertHistory.values())
      .filter(a => new Date(a.firedAt) < beforeDate);
    
    alertsToDelete.forEach(a => this.alertHistory.delete(a.id));
    return alertsToDelete.length;
  }

  async deleteAuditLogsByDate(beforeDate: Date): Promise<number> {
    return 0;
  }

  async getDashboardWidgets(userId: string): Promise<DashboardWidget[]> {
    return Array.from(this.dashboardWidgets.values())
      .filter(w => w.userId === userId)
      .sort((a, b) => a.order - b.order);
  }

  async getDashboardWidget(id: string): Promise<DashboardWidget | undefined> {
    return this.dashboardWidgets.get(id);
  }

  async createDashboardWidget(insertWidget: InsertDashboardWidget): Promise<DashboardWidget> {
    const id = randomUUID();
    const userWidgets = await this.getDashboardWidgets(insertWidget.userId);
    const maxOrder = userWidgets.length > 0 ? Math.max(...userWidgets.map(w => w.order)) : -1;
    
    const widget: DashboardWidget = {
      id,
      userId: insertWidget.userId,
      type: insertWidget.type,
      config: insertWidget.config ?? "{}",
      position: insertWidget.position ?? "{}",
      size: insertWidget.size ?? "{}",
      order: insertWidget.order ?? (maxOrder + 1),
      colorTheme: insertWidget.colorTheme ?? null,
      visibleMetrics: insertWidget.visibleMetrics ?? null,
      refreshInterval: insertWidget.refreshInterval ?? null,
      createdAt: new Date(),
    };
    this.dashboardWidgets.set(id, widget);
    return widget;
  }

  async updateDashboardWidget(id: string, updateData: UpdateDashboardWidget): Promise<DashboardWidget | undefined> {
    const existingWidget = this.dashboardWidgets.get(id);
    if (!existingWidget) return undefined;

    const updatedWidget: DashboardWidget = {
      ...existingWidget,
      ...(updateData.type !== undefined && { type: updateData.type }),
      ...(updateData.config !== undefined && { config: updateData.config }),
      ...(updateData.position !== undefined && { position: updateData.position }),
      ...(updateData.size !== undefined && { size: updateData.size }),
      ...(updateData.order !== undefined && { order: updateData.order }),
      ...(updateData.colorTheme !== undefined && { colorTheme: updateData.colorTheme }),
      ...(updateData.visibleMetrics !== undefined && { visibleMetrics: updateData.visibleMetrics }),
      ...(updateData.refreshInterval !== undefined && { refreshInterval: updateData.refreshInterval }),
    };
    this.dashboardWidgets.set(id, updatedWidget);
    return updatedWidget;
  }

  async deleteDashboardWidget(id: string): Promise<boolean> {
    return this.dashboardWidgets.delete(id);
  }

  async reorderDashboardWidgets(widgets: Array<{ id: string; order: number }>): Promise<void> {
    for (const { id, order } of widgets) {
      const widget = this.dashboardWidgets.get(id);
      if (widget) {
        widget.order = order;
        this.dashboardWidgets.set(id, widget);
      }
    }
  }

  async getServerGroups(): Promise<ServerGroup[]> {
    return Array.from(this.serverGroups.values()).sort((a, b) => a.order - b.order);
  }

  async getServerGroup(id: string): Promise<ServerGroup | undefined> {
    return this.serverGroups.get(id);
  }

  async createServerGroup(insertGroup: InsertServerGroup): Promise<ServerGroup> {
    const id = randomUUID();
    const groups = await this.getServerGroups();
    const maxOrder = groups.length > 0 ? Math.max(...groups.map(g => g.order)) : -1;
    const group: ServerGroup = {
      id,
      name: insertGroup.name,
      description: insertGroup.description || "",
      color: insertGroup.color || "#3b82f6",
      order: maxOrder + 1,
      createdAt: new Date(),
    };
    this.serverGroups.set(id, group);
    return group;
  }

  async updateServerGroup(id: string, updateData: UpdateServerGroup): Promise<ServerGroup | undefined> {
    const existing = this.serverGroups.get(id);
    if (!existing) return undefined;

    const updated: ServerGroup = {
      ...existing,
      ...(updateData.name !== undefined && { name: updateData.name }),
      ...(updateData.description !== undefined && { description: updateData.description }),
      ...(updateData.color !== undefined && { color: updateData.color }),
    };
    this.serverGroups.set(id, updated);
    return updated;
  }

  async deleteServerGroup(id: string): Promise<boolean> {
    Array.from(this.servers.values())
      .filter(server => server.groupId === id)
      .forEach(server => {
        this.servers.set(server.id, { ...server, groupId: null });
      });
    return this.serverGroups.delete(id);
  }

  async getServerTags(serverId: string): Promise<ServerTag[]> {
    return Array.from(this.serverTags.values())
      .filter(tag => tag.serverId === serverId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async getAllServerTags(): Promise<ServerTag[]> {
    return Array.from(this.serverTags.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async getAllTags(): Promise<string[]> {
    const allTags = Array.from(this.serverTags.values()).map(t => t.tag.toLowerCase());
    const uniqueTags = Array.from(new Set(allTags));
    return uniqueTags.sort();
  }

  async createServerTag(insertTag: InsertServerTag): Promise<ServerTag> {
    const normalizedTag = insertTag.tag.trim().toLowerCase();
    
    const existingTags = await this.getServerTags(insertTag.serverId);
    const duplicate = existingTags.find(t => t.tag.toLowerCase() === normalizedTag);
    
    if (duplicate) {
      throw new Error("Tag already exists for this server");
    }
    
    const id = randomUUID();
    const tag: ServerTag = {
      id,
      serverId: insertTag.serverId,
      tag: normalizedTag,
      createdAt: new Date(),
    };
    this.serverTags.set(id, tag);
    return tag;
  }

  async deleteServerTag(id: string): Promise<boolean> {
    return this.serverTags.delete(id);
  }

  async getReminders(userId: string): Promise<Reminder[]> {
    return Array.from(this.reminders.values())
      .filter(r => r.userId === userId)
      .sort((a, b) => new Date(a.triggerDate).getTime() - new Date(b.triggerDate).getTime());
  }

  async getReminder(id: string): Promise<Reminder | undefined> {
    return this.reminders.get(id);
  }

  async getRemindersByNote(noteId: string): Promise<Reminder[]> {
    return Array.from(this.reminders.values())
      .filter(r => r.linkedNoteId === noteId)
      .sort((a, b) => new Date(a.triggerDate).getTime() - new Date(b.triggerDate).getTime());
  }

  async getDueReminders(): Promise<Reminder[]> {
    const now = new Date();
    return Array.from(this.reminders.values())
      .filter(r => r.enabled && new Date(r.triggerDate) <= now)
      .sort((a, b) => new Date(a.triggerDate).getTime() - new Date(b.triggerDate).getTime());
  }

  async createReminder(insertReminder: InsertReminder): Promise<Reminder> {
    const id = randomUUID();
    const reminder: Reminder = {
      id,
      userId: insertReminder.userId,
      title: insertReminder.title,
      description: insertReminder.description || "",
      triggerDate: typeof insertReminder.triggerDate === 'string' 
        ? new Date(insertReminder.triggerDate) 
        : insertReminder.triggerDate,
      repeat: insertReminder.repeat || "none",
      linkedNoteId: insertReminder.linkedNoteId || null,
      telegramEnabled: insertReminder.telegramEnabled || false,
      enabled: insertReminder.enabled !== undefined ? insertReminder.enabled : true,
      createdAt: new Date(),
    };
    this.reminders.set(id, reminder);
    return reminder;
  }

  async updateReminder(id: string, updateReminder: UpdateReminder): Promise<Reminder | undefined> {
    const reminder = this.reminders.get(id);
    if (!reminder) return undefined;

    const updated: Reminder = {
      ...reminder,
      ...updateReminder,
      triggerDate: updateReminder.triggerDate 
        ? (typeof updateReminder.triggerDate === 'string' 
          ? new Date(updateReminder.triggerDate) 
          : updateReminder.triggerDate)
        : reminder.triggerDate,
    };
    this.reminders.set(id, updated);
    return updated;
  }

  async deleteReminder(id: string): Promise<boolean> {
    return this.reminders.delete(id);
  }

  async getTelegramSettings(userId: string): Promise<TelegramSettings | undefined> {
    return Array.from(this.telegramSettingsMap.values()).find(s => s.userId === userId);
  }

  async getFirstTelegramSettings(): Promise<TelegramSettings | undefined> {
    const allSettings = Array.from(this.telegramSettingsMap.values());
    return allSettings.find(s => s.enabled) || allSettings[0];
  }

  async saveTelegramSettings(userId: string, settings: InsertTelegramSettings): Promise<TelegramSettings> {
    const existing = await this.getTelegramSettings(userId);
    const now = new Date();
    
    if (existing) {
      const updated: TelegramSettings = {
        ...existing,
        chatId: settings.chatId,
        botToken: settings.botToken,
        enabled: settings.enabled !== undefined ? settings.enabled : existing.enabled,
        updatedAt: now,
      };
      this.telegramSettingsMap.set(existing.id, updated);
      return updated;
    }
    
    const id = randomUUID();
    const newSettings: TelegramSettings = {
      id,
      userId: settings.userId,
      chatId: settings.chatId,
      botToken: settings.botToken,
      enabled: settings.enabled !== undefined ? settings.enabled : true,
      createdAt: now,
      updatedAt: now,
    };
    this.telegramSettingsMap.set(id, newSettings);
    return newSettings;
  }

  async deleteTelegramSettings(userId: string): Promise<boolean> {
    const existing = await this.getTelegramSettings(userId);
    if (!existing) return false;
    return this.telegramSettingsMap.delete(existing.id);
  }

  async copyTriggersToGroup(sourceServerId: string, targetGroupId: string): Promise<void> {
    const sourceServer = await this.getServer(sourceServerId);
    if (!sourceServer) {
      throw new Error("Source server not found");
    }

    const targetGroup = await this.getServerGroup(targetGroupId);
    if (!targetGroup) {
      throw new Error("Target group not found");
    }

    const sourceTriggers = await this.getTriggers(sourceServerId);
    const targetServers = Array.from(this.servers.values()).filter(s => s.groupId === targetGroupId && s.id !== sourceServerId);

    for (const targetServer of targetServers) {
      const existingTriggers = await this.getTriggers(targetServer.id);
      
      for (const sourceTrigger of sourceTriggers) {
        const exists = existingTriggers.some(t => 
          t.name === sourceTrigger.name &&
          t.metricType === sourceTrigger.metricType &&
          t.condition === sourceTrigger.condition &&
          t.threshold === sourceTrigger.threshold
        );

        if (!exists) {
          await this.createTrigger({
            serverId: targetServer.id,
            name: sourceTrigger.name,
            metricType: sourceTrigger.metricType,
            condition: sourceTrigger.condition,
            threshold: sourceTrigger.threshold,
            duration: sourceTrigger.duration,
            enabled: sourceTrigger.enabled,
            telegramEnabled: sourceTrigger.telegramEnabled,
            schedule: sourceTrigger.schedule,
            recoveryNotification: sourceTrigger.recoveryNotification,
          });
        }
      }
    }
  }

  async getTopProblematicServers(limit: number, period: string): Promise<TopProblematicServer[]> {
    const now = Date.now();
    let periodInMs: number;

    switch (period) {
      case '7d':
        periodInMs = 7 * 24 * 60 * 60 * 1000;
        break;
      case '30d':
        periodInMs = 30 * 24 * 60 * 60 * 1000;
        break;
      default:
        periodInMs = 7 * 24 * 60 * 60 * 1000;
    }

    const cutoffDate = new Date(now - periodInMs);

    const alertCounts = new Map<string, number>();
    
    Array.from(this.alertHistory.values())
      .filter(alert => new Date(alert.firedAt) >= cutoffDate)
      .forEach(alert => {
        const count = alertCounts.get(alert.serverId) || 0;
        alertCounts.set(alert.serverId, count + 1);
      });

    const serverWithCounts: TopProblematicServer[] = [];
    
    for (const [serverId, alertCount] of Array.from(alertCounts.entries())) {
      const server = this.servers.get(serverId);
      if (server) {
        serverWithCounts.push({
          ...server,
          alertCount,
        });
      }
    }

    serverWithCounts.sort((a, b) => b.alertCount - a.alertCount);
    
    return serverWithCounts.slice(0, limit);
  }

  async createScript(data: InsertScript): Promise<Script> {
    const id = randomUUID();
    const now = new Date();
    
    const script: Script = {
      id,
      name: data.name,
      description: data.description || "",
      content: data.content,
      isPublic: data.isPublic ?? false,
      createdAt: now,
      updatedAt: now,
    };
    
    this.scripts.set(id, script);
    return script;
  }

  async getScripts(): Promise<Script[]> {
    return Array.from(this.scripts.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async getScript(id: string): Promise<Script | undefined> {
    return this.scripts.get(id);
  }

  async updateScript(id: string, data: UpdateScript): Promise<Script> {
    const existingScript = this.scripts.get(id);
    if (!existingScript) {
      throw new Error("Script not found");
    }

    const updatedScript: Script = {
      ...existingScript,
      ...(data.name !== undefined && { name: data.name }),
      ...(data.description !== undefined && { description: data.description }),
      ...(data.content !== undefined && { content: data.content }),
      ...(data.isPublic !== undefined && { isPublic: data.isPublic }),
      updatedAt: new Date(),
    };
    
    this.scripts.set(id, updatedScript);
    return updatedScript;
  }

  async deleteScript(id: string): Promise<void> {
    const deleted = this.scripts.delete(id);
    if (!deleted) {
      throw new Error("Script not found");
    }
  }

  async createAuditLog(log: InsertAuditLog): Promise<AuditLog> {
    const id = randomUUID();
    const auditLog: AuditLog = { 
      id,
      timestamp: new Date(),
      userId: log.userId,
      action: log.action,
      entity: log.entity,
      entityId: log.entityId || null,
      changes: log.changes || null,
      ip: log.ip || null,
      userAgent: log.userAgent || null,
    };
    this.auditLogs.set(id, auditLog);
    return auditLog;
  }

  async getAuditLogs(filters?: { userId?: string; entity?: string; limit?: number; offset?: number }): Promise<AuditLog[]> {
    let logs = Array.from(this.auditLogs.values());
    
    if (filters?.userId) {
      logs = logs.filter(log => log.userId === filters.userId);
    }
    if (filters?.entity) {
      logs = logs.filter(log => log.entity === filters.entity);
    }
    
    logs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    
    if (filters?.offset) {
      logs = logs.slice(filters.offset);
    }
    if (filters?.limit) {
      logs = logs.slice(0, filters.limit);
    }
    
    return logs;
  }
}

import { db } from "./db";
import { eq, and, or, desc, sql as drizzleSql, lte, gte, lt, inArray, isNull } from "drizzle-orm";
import { users, categories, notes, sites, siteCategories, files, fileCategories, servers, serverGroups, serverTags, metrics, aggregatedMetrics, triggers, alertHistory, dashboardWidgets, reminders, telegramSettings, scripts, auditLogs } from "@shared/schema";

export class PgStorage implements IStorage {
  async getUser(id: string): Promise<User | undefined> {
    const result = await db.select().from(users).where(eq(users.id, id));
    return result[0];
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const result = await db.insert(users).values(insertUser).returning();
    return result[0];
  }

  async ensureDefaultAdmin(hashedPassword: string): Promise<void> {
    // Single user system - ensure at least one user exists
    const existingUsers = await db.select().from(users);
    if (existingUsers.length === 0) {
      await this.createUser({
        password: hashedPassword,
      });
    }
  }

  async getNotes(categoryId?: string | null): Promise<Note[]> {
    if (categoryId !== undefined) {
      return await db.select().from(notes)
        .where(categoryId === null ? drizzleSql`${notes.categoryId} IS NULL` : eq(notes.categoryId, categoryId))
        .orderBy(desc(notes.priorityLevel), desc(notes.order), desc(notes.updatedAt));
    }
    return await db.select().from(notes)
      .orderBy(desc(notes.priorityLevel), desc(notes.order), desc(notes.updatedAt));
  }

  async getNote(id: string): Promise<Note | undefined> {
    const result = await db.select().from(notes).where(eq(notes.id, id));
    return result[0];
  }

  async createNote(insertNote: InsertNote): Promise<Note> {
    const categoryNotes = await this.getNotes(insertNote.categoryId || null);
    const maxOrder = categoryNotes.length > 0 ? Math.max(...categoryNotes.map(n => n.order)) : -1;
    
    const noteToInsert: any = {
      ...insertNote,
      order: maxOrder + 1,
      priorityLevel: 0,
    };
    
    if (insertNote.reminderDate) {
      noteToInsert.reminderDate = new Date(insertNote.reminderDate);
    }
    
    const result = await db.insert(notes).values(noteToInsert).returning();
    return result[0];
  }

  async updateNote(id: string, updateNote: UpdateNote): Promise<Note | undefined> {
    const dataToUpdate: any = { ...updateNote, updatedAt: new Date() };
    
    if (updateNote.reminderDate) {
      dataToUpdate.reminderDate = new Date(updateNote.reminderDate);
    }
    
    const result = await db.update(notes)
      .set(dataToUpdate)
      .where(eq(notes.id, id))
      .returning();
    return result[0];
  }

  async deleteNote(id: string): Promise<boolean> {
    const result = await db.delete(notes).where(eq(notes.id, id)).returning();
    return result.length > 0;
  }

  async setPriorityLevel(id: string, level: number): Promise<Note | undefined> {
    const result = await db.update(notes)
      .set({ priorityLevel: level, updatedAt: new Date() })
      .where(eq(notes.id, id))
      .returning();
    return result[0];
  }

  async moveNote(noteId: string, categoryId: string | null, order: number): Promise<Note | undefined> {
    const result = await db.update(notes)
      .set({ categoryId, order, updatedAt: new Date() })
      .where(eq(notes.id, noteId))
      .returning();
    return result[0];
  }

  async getCategories(): Promise<Category[]> {
    return await db.select().from(categories).orderBy(categories.order);
  }

  async getCategory(id: string): Promise<Category | undefined> {
    const result = await db.select().from(categories).where(eq(categories.id, id));
    return result[0];
  }

  async createCategory(insertCategory: InsertCategory): Promise<Category> {
    const allCategories = await this.getCategories();
    const maxOrder = allCategories.length > 0 ? Math.max(...allCategories.map(c => c.order)) : -1;
    
    const result = await db.insert(categories).values({
      ...insertCategory,
      order: maxOrder + 1,
    }).returning();
    return result[0];
  }

  async updateCategory(id: string, updateCategory: UpdateCategory): Promise<Category | undefined> {
    const result = await db.update(categories)
      .set(updateCategory)
      .where(eq(categories.id, id))
      .returning();
    return result[0];
  }

  async deleteCategory(id: string): Promise<boolean> {
    await db.update(notes)
      .set({ categoryId: null })
      .where(eq(notes.categoryId, id));
    
    const result = await db.delete(categories).where(eq(categories.id, id)).returning();
    return result.length > 0;
  }

  async getSites(categoryId?: string | null): Promise<Site[]> {
    if (categoryId !== undefined) {
      return await db.select().from(sites)
        .where(categoryId === null ? drizzleSql`${sites.categoryId} IS NULL` : eq(sites.categoryId, categoryId))
        .orderBy(desc(sites.importance), desc(sites.order));
    }
    return await db.select().from(sites).orderBy(desc(sites.importance), desc(sites.order));
  }

  async getSite(id: string): Promise<Site | undefined> {
    const result = await db.select().from(sites).where(eq(sites.id, id));
    return result[0];
  }

  async createSite(insertSite: InsertSite): Promise<Site> {
    const categorySites = await this.getSites(insertSite.categoryId || null);
    const maxOrder = categorySites.length > 0 ? Math.max(...categorySites.map(s => s.order)) : -1;
    
    const result = await db.insert(sites).values({
      ...insertSite,
      order: maxOrder + 1,
      importance: insertSite.importance || 0,
    }).returning();
    return result[0];
  }

  async updateSite(id: string, updateSite: UpdateSite): Promise<Site | undefined> {
    const result = await db.update(sites)
      .set(updateSite)
      .where(eq(sites.id, id))
      .returning();
    return result[0];
  }

  async deleteSite(id: string): Promise<boolean> {
    const result = await db.delete(sites).where(eq(sites.id, id)).returning();
    return result.length > 0;
  }

  async getSiteCategories(): Promise<SiteCategory[]> {
    return await db.select().from(siteCategories).orderBy(siteCategories.order);
  }

  async getSiteCategory(id: string): Promise<SiteCategory | undefined> {
    const result = await db.select().from(siteCategories).where(eq(siteCategories.id, id));
    return result[0];
  }

  async createSiteCategory(insertCategory: InsertSiteCategory): Promise<SiteCategory> {
    const allCategories = await this.getSiteCategories();
    const maxOrder = allCategories.length > 0 ? Math.max(...allCategories.map(c => c.order)) : -1;
    
    const result = await db.insert(siteCategories).values({
      ...insertCategory,
      order: maxOrder + 1,
    }).returning();
    return result[0];
  }

  async updateSiteCategory(id: string, updateCategory: UpdateSiteCategory): Promise<SiteCategory | undefined> {
    const result = await db.update(siteCategories)
      .set(updateCategory)
      .where(eq(siteCategories.id, id))
      .returning();
    return result[0];
  }

  async deleteSiteCategory(id: string): Promise<boolean> {
    await db.update(sites)
      .set({ categoryId: null })
      .where(eq(sites.categoryId, id));
    
    const result = await db.delete(siteCategories).where(eq(siteCategories.id, id)).returning();
    return result.length > 0;
  }

  async getFiles(categoryId?: string | null, autoCategory?: string | null): Promise<File[]> {
    if (categoryId !== undefined && autoCategory !== undefined) {
      return await db.select().from(files)
        .where(
          and(
            categoryId === null ? drizzleSql`${files.categoryId} IS NULL` : eq(files.categoryId, categoryId),
            autoCategory === null ? drizzleSql`${files.autoCategory} IS NULL` : eq(files.autoCategory, autoCategory)
          )
        )
        .orderBy(desc(files.uploadedAt));
    } else if (categoryId !== undefined) {
      return await db.select().from(files)
        .where(categoryId === null ? drizzleSql`${files.categoryId} IS NULL` : eq(files.categoryId, categoryId))
        .orderBy(desc(files.uploadedAt));
    } else if (autoCategory !== undefined) {
      return await db.select().from(files)
        .where(autoCategory === null ? drizzleSql`${files.autoCategory} IS NULL` : eq(files.autoCategory, autoCategory))
        .orderBy(desc(files.uploadedAt));
    }
    
    return await db.select().from(files).orderBy(desc(files.uploadedAt));
  }

  async getFile(id: string): Promise<File | undefined> {
    const result = await db.select().from(files).where(eq(files.id, id));
    return result[0];
  }

  async createFile(insertFile: InsertFile): Promise<File> {
    const result = await db.insert(files).values(insertFile).returning();
    return result[0];
  }

  async updateFile(id: string, updateFile: UpdateFile): Promise<File | undefined> {
    const result = await db.update(files)
      .set(updateFile)
      .where(eq(files.id, id))
      .returning();
    return result[0];
  }

  async deleteFile(id: string): Promise<boolean> {
    const file = await this.getFile(id);
    if (file) {
      try {
        await fs.unlink(file.filePath);
      } catch (error) {
        console.error("Error deleting file:", error);
      }
    }
    const result = await db.delete(files).where(eq(files.id, id)).returning();
    return result.length > 0;
  }

  async getFileCategories(): Promise<FileCategory[]> {
    return await db.select().from(fileCategories).orderBy(fileCategories.order);
  }

  async getFileCategory(id: string): Promise<FileCategory | undefined> {
    const result = await db.select().from(fileCategories).where(eq(fileCategories.id, id));
    return result[0];
  }

  async createFileCategory(insertCategory: InsertFileCategory): Promise<FileCategory> {
    const allCategories = await this.getFileCategories();
    const maxOrder = allCategories.length > 0 ? Math.max(...allCategories.map(c => c.order)) : -1;
    
    const result = await db.insert(fileCategories).values({
      ...insertCategory,
      order: maxOrder + 1,
    }).returning();
    return result[0];
  }

  async updateFileCategory(id: string, updateCategory: UpdateFileCategory): Promise<FileCategory | undefined> {
    const result = await db.update(fileCategories)
      .set(updateCategory)
      .where(eq(fileCategories.id, id))
      .returning();
    return result[0];
  }

  async deleteFileCategory(id: string): Promise<boolean> {
    await db.update(files)
      .set({ categoryId: null })
      .where(eq(files.categoryId, id));
    
    const result = await db.delete(fileCategories).where(eq(fileCategories.id, id)).returning();
    return result.length > 0;
  }

  async getServers(): Promise<Server[]> {
    // Optimized query using JOINs to avoid N+1 problem
    const serversWithRelations = await db
      .select({
        server: servers,
        group: serverGroups,
        tag: serverTags,
      })
      .from(servers)
      .leftJoin(serverGroups, eq(servers.groupId, serverGroups.id))
      .leftJoin(serverTags, eq(servers.id, serverTags.serverId))
      .orderBy(servers.name);

    // Aggregate results: group by server and collect tags
    const serverMap = new Map<string, Server & { group?: ServerGroup | null; tags?: string[] }>();
    
    for (const row of serversWithRelations) {
      if (!serverMap.has(row.server.id)) {
        serverMap.set(row.server.id, {
          ...row.server,
          group: row.group || null,
          tags: [],
        });
      }
      if (row.tag) {
        const server = serverMap.get(row.server.id)!;
        if (server.tags) {
          server.tags.push(row.tag.tag);
        }
      }
    }

    // Return just the servers (without extra properties for type compatibility)
    return Array.from(serverMap.values()).map(({ group, tags, ...server }) => server);
  }

  async getServer(id: string): Promise<Server | undefined> {
    const result = await db.select().from(servers).where(eq(servers.id, id));
    return result[0];
  }

  async getServerByApiKey(apiKey: string): Promise<Server | undefined> {
    const result = await db.select().from(servers).where(eq(servers.apiKey, apiKey));
    return result[0];
  }

  async createServer(insertServer: InsertServer): Promise<Server> {
    const apiKey = randomUUID();
    const result = await db.insert(servers).values({
      ...insertServer,
      apiKey,
      status: "offline",
    }).returning();
    return result[0];
  }

  async updateServer(id: string, updateServer: UpdateServer): Promise<Server | undefined> {
    const result = await db.update(servers)
      .set(updateServer)
      .where(eq(servers.id, id))
      .returning();
    return result[0];
  }

  async deleteServer(id: string): Promise<boolean> {
    const result = await db.delete(servers).where(eq(servers.id, id)).returning();
    return result.length > 0;
  }

  async updateServerStatus(id: string, status: string, lastSeen: Date | null): Promise<Server | undefined> {
    const result = await db.update(servers)
      .set({ status, lastSeen })
      .where(eq(servers.id, id))
      .returning();
    return result[0];
  }

  async updateServerMetadata(id: string, metadata: {
    hostname: string;
    internalIp?: string;
    externalIp?: string;
    osInfo: string;
    cpuCores: number;
    ramTotal: number;
    diskTotal: number;
    architecture: string;
    agentVersion: string;
  }): Promise<Server | undefined> {
    const result = await db.update(servers)
      .set(metadata)
      .where(eq(servers.id, id))
      .returning();
    return result[0];
  }

  async regenerateApiKey(id: string): Promise<Server | undefined> {
    const newApiKey = randomUUID();
    const result = await db.update(servers)
      .set({ apiKey: newApiKey })
      .where(eq(servers.id, id))
      .returning();
    return result[0];
  }

  async triggerAgentUpdate(serverId: string, version: string): Promise<void> {
    const serverResult = await db.select().from(servers).where(eq(servers.id, serverId));
    const server = serverResult[0];
    
    if (!server) {
      throw new Error("Server not found");
    }

    await db.update(servers)
      .set({
        pendingUpdate: true,
        pendingUpdateVersion: version,
        pendingUpdateTriggeredAt: new Date(),
      })
      .where(eq(servers.id, serverId));
  }

  async clearPendingUpdate(serverId: string): Promise<void> {
    await db.update(servers)
      .set({
        pendingUpdate: false,
        pendingUpdateVersion: null,
        pendingUpdateTriggeredAt: null,
      })
      .where(eq(servers.id, serverId));
  }

  async getMetrics(serverId: string, limit?: number, offset?: number): Promise<Metric[]> {
    let query = db.select().from(metrics)
      .where(eq(metrics.serverId, serverId))
      .orderBy(desc(metrics.timestamp));
    
    if (offset && offset > 0) {
      query = query.offset(offset) as any;
    }
    
    if (limit && limit > 0) {
      query = query.limit(limit) as any;
    }
    
    return await query;
  }

  async getMetricsMultiServer(serverIds: string[], startTime?: Date, endTime?: Date): Promise<Metric[]> {
    const conditions = [inArray(metrics.serverId, serverIds)];
    
    if (startTime) {
      conditions.push(gte(metrics.timestamp, startTime));
    }
    
    if (endTime) {
      conditions.push(lte(metrics.timestamp, endTime));
    }
    
    return await db.select().from(metrics)
      .where(and(...conditions))
      .orderBy(metrics.timestamp);
  }

  async getLatestMetric(serverId: string): Promise<Metric | undefined> {
    const result = await db.select().from(metrics)
      .where(eq(metrics.serverId, serverId))
      .orderBy(desc(metrics.timestamp))
      .limit(1);
    return result[0];
  }

  async getLatestMetricsForServers(serverIds: string[]): Promise<Map<string, Metric>> {
    if (serverIds.length === 0) {
      return new Map();
    }

    // Use PostgreSQL DISTINCT ON to get latest metric per server efficiently
    const latestMetrics = await db
      .select()
      .from(metrics)
      .where(inArray(metrics.serverId, serverIds))
      .orderBy(metrics.serverId, desc(metrics.timestamp))
      .then(rows => {
        // Group by serverId and take the first (latest) for each
        const grouped = new Map<string, Metric>();
        for (const row of rows) {
          if (!grouped.has(row.serverId)) {
            grouped.set(row.serverId, row);
          }
        }
        return grouped;
      });

    return latestMetrics;
  }

  async createMetric(serverId: string, insertMetric: InsertMetric): Promise<Metric> {
    const integerFields = [
      'cpuCores', 'uptime', 'processes', 
      'dockerContainersTotal', 'dockerContainersRunning', 'dockerContainersStopped'
    ];
    const bigintFields = [
      'ramUsed', 'ramTotal', 'diskUsed', 'diskTotal', 
      'networkRx', 'networkTx', 'diskReadBytes', 'diskWriteBytes', 'dockerRamUsageTotal'
    ];
    
    const metricData: any = {
      serverId,
      ...insertMetric,
    };
    
    for (const field of integerFields) {
      if (metricData[field] !== undefined && metricData[field] !== null) {
        metricData[field] = Math.round(Number(metricData[field]) || 0);
      }
    }
    
    for (const field of bigintFields) {
      if (metricData[field] !== undefined && metricData[field] !== null) {
        metricData[field] = Math.round(Number(metricData[field]) || 0);
      }
    }
    
    const result = await db.insert(metrics).values(metricData).returning();
    return result[0];
  }

  async deleteOldMetrics(serverId: string, keepCount: number): Promise<number> {
    const allMetrics = await db.select().from(metrics)
      .where(eq(metrics.serverId, serverId))
      .orderBy(desc(metrics.timestamp));
    
    if (allMetrics.length <= keepCount) {
      return 0;
    }
    
    const metricsToDelete = allMetrics.slice(keepCount);
    const idsToDelete = metricsToDelete.map(m => m.id);
    
    if (idsToDelete.length === 0) {
      return 0;
    }
    
    const result = await db.delete(metrics)
      .where(drizzleSql`${metrics.id} = ANY(${idsToDelete})`)
      .returning();
    
    return result.length;
  }

  async deleteMetricsByDate(serverId: string, beforeDate: Date): Promise<number> {
    const result = await db.delete(metrics)
      .where(and(
        eq(metrics.serverId, serverId),
        lte(metrics.timestamp, beforeDate)
      ))
      .returning();
    
    return result.length;
  }

  async getMetricsAggregates(serverId: string, period: string): Promise<Aggregates> {
    const now = new Date();
    let startTime = new Date();

    switch (period) {
      case "1h":
        startTime = new Date(now.getTime() - 60 * 60 * 1000);
        break;
      case "6h":
        startTime = new Date(now.getTime() - 6 * 60 * 60 * 1000);
        break;
      case "24h":
        startTime = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        break;
      case "7d":
        startTime = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case "30d":
        startTime = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      default:
        startTime = new Date(now.getTime() - 60 * 60 * 1000);
    }

    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    
    let cpuValues: number[] = [];
    let ramValues: number[] = [];
    let diskValues: number[] = [];

    if (startTime < oneDayAgo) {
      const aggregatedData = await db.select().from(aggregatedMetrics)
        .where(and(
          eq(aggregatedMetrics.serverId, serverId),
          gte(aggregatedMetrics.periodStart, startTime),
          lt(aggregatedMetrics.periodEnd, oneDayAgo)
        ))
        .orderBy(aggregatedMetrics.periodStart);

      for (const agg of aggregatedData) {
        cpuValues.push(agg.cpuMin, agg.cpuMax, agg.cpuAvg);
        const ramTotal = agg.ramMax > 0 ? agg.ramMax * 1.2 : 1;
        ramValues.push(
          Math.round((agg.ramMin / ramTotal) * 100),
          Math.round((agg.ramMax / ramTotal) * 100),
          Math.round((agg.ramAvg / ramTotal) * 100)
        );
        const diskTotal = agg.diskMax > 0 ? agg.diskMax * 1.2 : 1;
        diskValues.push(
          Math.round((agg.diskMin / diskTotal) * 100),
          Math.round((agg.diskMax / diskTotal) * 100),
          Math.round((agg.diskAvg / diskTotal) * 100)
        );
      }
    }

    const recentMetrics = await db.select().from(metrics)
      .where(and(
        eq(metrics.serverId, serverId),
        gte(metrics.timestamp, oneDayAgo)
      ))
      .orderBy(metrics.timestamp);

    if (recentMetrics.length > 0) {
      cpuValues.push(...recentMetrics.map(m => m.cpuUsage));
      ramValues.push(...recentMetrics.map(m => m.ramTotal > 0 ? Math.round((m.ramUsed / m.ramTotal) * 100) : 0));
      diskValues.push(...recentMetrics.map(m => m.diskTotal > 0 ? Math.round((m.diskUsed / m.diskTotal) * 100) : 0));
    }

    if (cpuValues.length === 0) {
      return {
        cpu: { min: 0, max: 0, avg: 0 },
        ram: { min: 0, max: 0, avg: 0 },
        disk: { min: 0, max: 0, avg: 0 },
      };
    }

    return {
      cpu: {
        min: Math.min(...cpuValues),
        max: Math.max(...cpuValues),
        avg: Math.round(cpuValues.reduce((a, b) => a + b, 0) / cpuValues.length),
      },
      ram: {
        min: Math.min(...ramValues),
        max: Math.max(...ramValues),
        avg: Math.round(ramValues.reduce((a, b) => a + b, 0) / ramValues.length),
      },
      disk: {
        min: Math.min(...diskValues),
        max: Math.max(...diskValues),
        avg: Math.round(diskValues.reduce((a, b) => a + b, 0) / diskValues.length),
      },
    };
  }

  async getServerUptime(serverId: string, period: string): Promise<ServerUptime> {
    const serverResult = await db.select().from(servers).where(eq(servers.id, serverId));
    const server = serverResult[0];
    
    if (!server) {
      return { uptime: 0 };
    }

    const now = new Date();
    let startTime = new Date();

    switch (period) {
      case "7d":
        startTime = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case "30d":
        startTime = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      default:
        startTime = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    }

    if (server.createdAt && new Date(server.createdAt) > startTime) {
      startTime = new Date(server.createdAt);
    }

    const allMetrics = await db.select().from(metrics)
      .where(and(
        eq(metrics.serverId, serverId),
        gte(metrics.timestamp, startTime)
      ))
      .orderBy(metrics.timestamp);

    if (allMetrics.length === 0) {
      return { uptime: 0 };
    }

    const DOWNTIME_THRESHOLD_MS = 10 * 60 * 1000;
    const totalPeriod = now.getTime() - startTime.getTime();
    let totalOnlineTime = 0;

    for (let i = 0; i < allMetrics.length - 1; i++) {
      const currentTime = new Date(allMetrics[i].timestamp).getTime();
      const nextTime = new Date(allMetrics[i + 1].timestamp).getTime();
      const gap = nextTime - currentTime;

      if (gap <= DOWNTIME_THRESHOLD_MS) {
        totalOnlineTime += gap;
      }
    }

    const lastMetricTime = new Date(allMetrics[allMetrics.length - 1].timestamp).getTime();
    const timeSinceLastMetric = now.getTime() - lastMetricTime;
    
    if (timeSinceLastMetric <= DOWNTIME_THRESHOLD_MS) {
      totalOnlineTime += timeSinceLastMetric;
    }

    const uptimePercent = totalPeriod > 0 ? (totalOnlineTime / totalPeriod) * 100 : 0;
    return { uptime: Math.min(100, Math.max(0, Math.round(uptimePercent * 10) / 10)) };
  }

  async getExtendedAnalytics(serverId: string, period: string): Promise<ExtendedAnalytics> {
    const now = new Date();
    let startTime = new Date();

    switch (period) {
      case "1h":
        startTime = new Date(now.getTime() - 60 * 60 * 1000);
        break;
      case "6h":
        startTime = new Date(now.getTime() - 6 * 60 * 60 * 1000);
        break;
      case "24h":
        startTime = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        break;
      case "7d":
        startTime = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case "30d":
        startTime = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      default:
        startTime = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    }

    const metricsData = await db.select().from(metrics)
      .where(and(
        eq(metrics.serverId, serverId),
        gte(metrics.timestamp, startTime)
      ))
      .orderBy(metrics.timestamp);

    const alertsData = await db.select().from(alertHistory)
      .where(and(
        eq(alertHistory.serverId, serverId),
        gte(alertHistory.firedAt, startTime)
      ));

    const cpuSaturation = { low: 0, medium: 0, high: 0, critical: 0 };
    const ramSaturation = { low: 0, medium: 0, high: 0, critical: 0 };
    
    let totalRxBytes = 0;
    let totalTxBytes = 0;
    let peakRxPerSecond = 0;
    let peakTxPerSecond = 0;

    for (const m of metricsData) {
      const cpuUsage = m.cpuUsage;
      if (cpuUsage < 50) cpuSaturation.low++;
      else if (cpuUsage < 75) cpuSaturation.medium++;
      else if (cpuUsage < 90) cpuSaturation.high++;
      else cpuSaturation.critical++;

      const ramPercent = m.ramTotal > 0 ? (m.ramUsed / m.ramTotal) * 100 : 0;
      if (ramPercent < 50) ramSaturation.low++;
      else if (ramPercent < 75) ramSaturation.medium++;
      else if (ramPercent < 90) ramSaturation.high++;
      else ramSaturation.critical++;

      totalRxBytes += m.networkRx;
      totalTxBytes += m.networkTx;
      if (m.networkRx > peakRxPerSecond) peakRxPerSecond = m.networkRx;
      if (m.networkTx > peakTxPerSecond) peakTxPerSecond = m.networkTx;
    }

    const totalMetrics = metricsData.length;
    if (totalMetrics > 0) {
      const factor = 100 / totalMetrics;
      cpuSaturation.low = Math.round(cpuSaturation.low * factor);
      cpuSaturation.medium = Math.round(cpuSaturation.medium * factor);
      cpuSaturation.high = Math.round(cpuSaturation.high * factor);
      cpuSaturation.critical = Math.round(cpuSaturation.critical * factor);

      ramSaturation.low = Math.round(ramSaturation.low * factor);
      ramSaturation.medium = Math.round(ramSaturation.medium * factor);
      ramSaturation.high = Math.round(ramSaturation.high * factor);
      ramSaturation.critical = Math.round(ramSaturation.critical * factor);
    }

    let diskGrowthMBPerDay: number | null = null;
    if (metricsData.length >= 2) {
      const firstMetric = metricsData[0];
      const lastMetric = metricsData[metricsData.length - 1];
      const timeDiff = new Date(lastMetric.timestamp).getTime() - new Date(firstMetric.timestamp).getTime();
      if (timeDiff > 0) {
        const diskDiff = lastMetric.diskUsed - firstMetric.diskUsed;
        const daysElapsed = timeDiff / (1000 * 60 * 60 * 24);
        if (daysElapsed > 0) {
          diskGrowthMBPerDay = Math.round((diskDiff / (1024 * 1024)) / daysElapsed);
        }
      }
    }

    const avgRxPerSecond = totalMetrics > 0 ? Math.round(totalRxBytes / totalMetrics) : 0;
    const avgTxPerSecond = totalMetrics > 0 ? Math.round(totalTxBytes / totalMetrics) : 0;

    return {
      cpuSaturation,
      ramSaturation,
      diskGrowthMBPerDay,
      totalAlerts: alertsData.length,
      networkStats: {
        totalRxBytes,
        totalTxBytes,
        avgRxPerSecond,
        avgTxPerSecond,
        peakRxPerSecond,
        peakTxPerSecond,
      },
    };
  }

  async getHeatmapMetrics(serverId: string, metric: string, startDate: Date, endDate: Date): Promise<HeatmapBucket[]> {
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    
    const recentResult = await db.execute<{
      day: string;
      hour: number;
      avg_value: string;
    }>(drizzleSql`
      SELECT 
        DATE(timestamp) as day,
        EXTRACT(HOUR FROM timestamp)::integer as hour,
        CASE 
          WHEN ${drizzleSql.raw(`'${metric}'`)} = 'cpu' THEN 
            ROUND(AVG(cpu_usage))
          WHEN ${drizzleSql.raw(`'${metric}'`)} = 'ram' THEN 
            ROUND(AVG(CASE WHEN ram_total > 0 THEN (ram_used::float / ram_total::float) * 100 ELSE 0 END))
          WHEN ${drizzleSql.raw(`'${metric}'`)} = 'disk' THEN 
            ROUND(AVG(CASE WHEN disk_total > 0 THEN (disk_used::float / disk_total::float) * 100 ELSE 0 END))
          ELSE 0
        END as avg_value
      FROM metrics
      WHERE server_id = ${serverId}
        AND timestamp >= ${oneDayAgo}
        AND timestamp <= ${endDate}
      GROUP BY DATE(timestamp), EXTRACT(HOUR FROM timestamp)
      ORDER BY day, hour
    `);

    const buckets = recentResult.rows.map(row => ({
      day: row.day,
      hour: row.hour,
      value: parseInt(row.avg_value, 10),
    }));

    if (startDate < oneDayAgo) {
      const aggregatedResult = await db.execute<{
        day: string;
        hour: number;
        avg_value: string;
      }>(drizzleSql`
        SELECT 
          DATE(period_start) as day,
          EXTRACT(HOUR FROM period_start)::integer as hour,
          CASE 
            WHEN ${drizzleSql.raw(`'${metric}'`)} = 'cpu' THEN 
              ROUND(cpu_avg)
            WHEN ${drizzleSql.raw(`'${metric}'`)} = 'ram' THEN 
              ROUND(CASE WHEN ram_max > 0 THEN (ram_avg::float / (ram_max::float * 1.2)) * 100 ELSE 0 END)
            WHEN ${drizzleSql.raw(`'${metric}'`)} = 'disk' THEN 
              ROUND(CASE WHEN disk_max > 0 THEN (disk_avg::float / (disk_max::float * 1.2)) * 100 ELSE 0 END)
            ELSE 0
          END as avg_value
        FROM aggregated_metrics
        WHERE server_id = ${serverId}
          AND period_start >= ${startDate}
          AND period_start < ${oneDayAgo}
          AND period_type = 'hourly'
        GROUP BY DATE(period_start), EXTRACT(HOUR FROM period_start), cpu_avg, ram_avg, ram_max, disk_avg, disk_max
        ORDER BY day, hour
      `);

      const aggregatedBuckets = aggregatedResult.rows.map(row => ({
        day: row.day,
        hour: row.hour,
        value: parseInt(row.avg_value, 10),
      }));

      buckets.push(...aggregatedBuckets);
    }

    return buckets.sort((a, b) => {
      if (a.day !== b.day) return a.day.localeCompare(b.day);
      return a.hour - b.hour;
    });
  }

  async createAggregatedMetric(data: InsertAggregatedMetric): Promise<AggregatedMetric> {
    const result = await db.insert(aggregatedMetrics).values(data).returning();
    return result[0];
  }

  async getAggregatedMetrics(serverId: string, periodType: string, start: Date, end: Date): Promise<AggregatedMetric[]> {
    return await db.select().from(aggregatedMetrics)
      .where(and(
        eq(aggregatedMetrics.serverId, serverId),
        eq(aggregatedMetrics.periodType, periodType),
        gte(aggregatedMetrics.periodStart, start),
        lte(aggregatedMetrics.periodEnd, end)
      ))
      .orderBy(aggregatedMetrics.periodStart);
  }

  async getMetricsByDateRange(serverId: string, start: Date, end: Date): Promise<Metric[]> {
    return await db.select().from(metrics)
      .where(and(
        eq(metrics.serverId, serverId),
        gte(metrics.timestamp, start),
        lte(metrics.timestamp, end)
      ))
      .orderBy(metrics.timestamp);
  }

  async deleteMetricsByDateRange(serverId: string, start: Date, end: Date): Promise<number> {
    const result = await db.delete(metrics)
      .where(and(
        eq(metrics.serverId, serverId),
        gte(metrics.timestamp, start),
        lte(metrics.timestamp, end)
      ))
      .returning();
    
    return result.length;
  }

  async getTriggers(serverId: string): Promise<Trigger[]> {
    return await db.select().from(triggers)
      .where(eq(triggers.serverId, serverId))
      .orderBy(triggers.name);
  }

  async getTrigger(id: string): Promise<Trigger | undefined> {
    const result = await db.select().from(triggers).where(eq(triggers.id, id));
    return result[0];
  }

  async createTrigger(insertTrigger: InsertTrigger): Promise<Trigger> {
    const result = await db.insert(triggers).values(insertTrigger).returning();
    return result[0];
  }

  async updateTrigger(id: string, updateTrigger: UpdateTrigger): Promise<Trigger | undefined> {
    const processedData = {
      ...updateTrigger,
      ...(updateTrigger.snoozedUntil && { snoozedUntil: typeof updateTrigger.snoozedUntil === 'string' ? new Date(updateTrigger.snoozedUntil) : updateTrigger.snoozedUntil }),
      ...(updateTrigger.lastAlertSent && { lastAlertSent: typeof updateTrigger.lastAlertSent === 'string' ? new Date(updateTrigger.lastAlertSent) : updateTrigger.lastAlertSent }),
    };
    
    const result = await db.update(triggers)
      .set(processedData as any)
      .where(eq(triggers.id, id))
      .returning();
    return result[0];
  }

  async deleteTrigger(id: string): Promise<boolean> {
    const result = await db.delete(triggers).where(eq(triggers.id, id)).returning();
    return result.length > 0;
  }

  async getAlertHistory(serverId: string, limit?: number): Promise<AlertHistory[]> {
    if (limit && limit > 0) {
      return await db.select().from(alertHistory)
        .where(eq(alertHistory.serverId, serverId))
        .orderBy(desc(alertHistory.firedAt))
        .limit(limit);
    }
    
    return await db.select().from(alertHistory)
      .where(eq(alertHistory.serverId, serverId))
      .orderBy(desc(alertHistory.firedAt));
  }

  async getUnresolvedAlerts(serverId: string): Promise<AlertHistory[]> {
    return await db.select().from(alertHistory)
      .where(and(eq(alertHistory.serverId, serverId), isNull(alertHistory.resolvedAt)));
  }

  async createAlertHistory(insertAlert: InsertAlertHistory): Promise<AlertHistory> {
    const alertData: any = {
      ...insertAlert,
      currentValue: Math.round(Number(insertAlert.currentValue) || 0),
      threshold: Math.round(Number(insertAlert.threshold) || 0),
    };
    const result = await db.insert(alertHistory).values(alertData).returning();
    return result[0];
  }

  async updateAlertHistory(id: string, data: { resolvedAt: Date }): Promise<AlertHistory | undefined> {
    const result = await db.update(alertHistory)
      .set({ resolvedAt: data.resolvedAt })
      .where(eq(alertHistory.id, id))
      .returning();
    
    return result[0];
  }

  async deleteAlertHistoryByDate(beforeDate: Date): Promise<number> {
    const result = await db.delete(alertHistory)
      .where(lte(alertHistory.firedAt, beforeDate))
      .returning();
    
    return result.length;
  }

  async deleteAuditLogsByDate(beforeDate: Date): Promise<number> {
    const result = await db.delete(auditLogs)
      .where(lte(auditLogs.timestamp, beforeDate))
      .returning();
    
    return result.length;
  }

  async getDashboardWidgets(userId: string): Promise<DashboardWidget[]> {
    return await db.select().from(dashboardWidgets)
      .where(eq(dashboardWidgets.userId, userId))
      .orderBy(dashboardWidgets.order);
  }

  async getDashboardWidget(id: string): Promise<DashboardWidget | undefined> {
    const result = await db.select().from(dashboardWidgets)
      .where(eq(dashboardWidgets.id, id));
    return result[0];
  }

  async createDashboardWidget(insertWidget: InsertDashboardWidget): Promise<DashboardWidget> {
    const userWidgets = await this.getDashboardWidgets(insertWidget.userId);
    const maxOrder = userWidgets.length > 0 ? Math.max(...userWidgets.map(w => w.order)) : -1;
    
    const widgetData: any = {
      ...insertWidget,
      order: insertWidget.order ?? (maxOrder + 1),
    };
    
    const result = await db.insert(dashboardWidgets).values(widgetData).returning();
    return result[0];
  }

  async updateDashboardWidget(id: string, updateWidget: UpdateDashboardWidget): Promise<DashboardWidget | undefined> {
    const result = await db.update(dashboardWidgets)
      .set(updateWidget)
      .where(eq(dashboardWidgets.id, id))
      .returning();
    return result[0];
  }

  async deleteDashboardWidget(id: string): Promise<boolean> {
    const result = await db.delete(dashboardWidgets)
      .where(eq(dashboardWidgets.id, id))
      .returning();
    return result.length > 0;
  }

  async reorderDashboardWidgets(widgets: Array<{ id: string; order: number }>): Promise<void> {
    for (const { id, order } of widgets) {
      await db.update(dashboardWidgets)
        .set({ order })
        .where(eq(dashboardWidgets.id, id));
    }
  }

  async getServerGroups(): Promise<ServerGroup[]> {
    return await db.select().from(serverGroups).orderBy(serverGroups.order);
  }

  async getServerGroup(id: string): Promise<ServerGroup | undefined> {
    const result = await db.select().from(serverGroups).where(eq(serverGroups.id, id));
    return result[0];
  }

  async createServerGroup(insertGroup: InsertServerGroup): Promise<ServerGroup> {
    const groups = await this.getServerGroups();
    const maxOrder = groups.length > 0 ? Math.max(...groups.map(g => g.order)) : -1;
    const result = await db.insert(serverGroups).values({
      name: insertGroup.name,
      description: insertGroup.description || "",
      color: insertGroup.color || "#3b82f6",
      order: maxOrder + 1,
    }).returning();
    return result[0];
  }

  async updateServerGroup(id: string, updateData: UpdateServerGroup): Promise<ServerGroup | undefined> {
    const result = await db.update(serverGroups)
      .set(updateData)
      .where(eq(serverGroups.id, id))
      .returning();
    return result[0];
  }

  async deleteServerGroup(id: string): Promise<boolean> {
    await db.update(servers)
      .set({ groupId: null })
      .where(eq(servers.groupId, id));
    const result = await db.delete(serverGroups).where(eq(serverGroups.id, id));
    return result.rowCount ? result.rowCount > 0 : false;
  }

  async getServerTags(serverId: string): Promise<ServerTag[]> {
    return await db.select().from(serverTags)
      .where(eq(serverTags.serverId, serverId))
      .orderBy(desc(serverTags.createdAt));
  }

  async getAllServerTags(): Promise<ServerTag[]> {
    return await db.select().from(serverTags)
      .orderBy(desc(serverTags.createdAt));
  }

  async getAllTags(): Promise<string[]> {
    const result = await db.select({ tag: serverTags.tag }).from(serverTags);
    const uniqueTags = Array.from(new Set(result.map(r => r.tag.toLowerCase())));
    return uniqueTags.sort();
  }

  async createServerTag(insertTag: InsertServerTag): Promise<ServerTag> {
    const normalizedTag = insertTag.tag.trim().toLowerCase();
    
    const existingTags = await this.getServerTags(insertTag.serverId);
    const duplicate = existingTags.find(t => t.tag.toLowerCase() === normalizedTag);
    
    if (duplicate) {
      throw new Error("Tag already exists for this server");
    }
    
    const result = await db.insert(serverTags).values({
      serverId: insertTag.serverId,
      tag: normalizedTag,
    }).returning();
    return result[0];
  }

  async deleteServerTag(id: string): Promise<boolean> {
    const result = await db.delete(serverTags).where(eq(serverTags.id, id));
    return result.rowCount ? result.rowCount > 0 : false;
  }

  async getReminders(userId: string): Promise<Reminder[]> {
    return await db.select().from(reminders)
      .where(eq(reminders.userId, userId))
      .orderBy(reminders.triggerDate);
  }

  async getReminder(id: string): Promise<Reminder | undefined> {
    const result = await db.select().from(reminders).where(eq(reminders.id, id));
    return result[0];
  }

  async getRemindersByNote(noteId: string): Promise<Reminder[]> {
    return await db.select().from(reminders)
      .where(eq(reminders.linkedNoteId, noteId))
      .orderBy(reminders.triggerDate);
  }

  async getDueReminders(): Promise<Reminder[]> {
    const now = new Date();
    return await db.select().from(reminders)
      .where(and(
        eq(reminders.enabled, true),
        lte(reminders.triggerDate, now)
      ))
      .orderBy(reminders.triggerDate);
  }

  async createReminder(insertReminder: InsertReminder): Promise<Reminder> {
    const result = await db.insert(reminders).values({
      userId: insertReminder.userId,
      title: insertReminder.title,
      description: insertReminder.description || "",
      triggerDate: typeof insertReminder.triggerDate === 'string' 
        ? new Date(insertReminder.triggerDate) 
        : insertReminder.triggerDate,
      repeat: insertReminder.repeat || "none",
      linkedNoteId: insertReminder.linkedNoteId || null,
      telegramEnabled: insertReminder.telegramEnabled || false,
      enabled: insertReminder.enabled !== undefined ? insertReminder.enabled : true,
    }).returning();
    return result[0];
  }

  async updateReminder(id: string, updateReminder: UpdateReminder): Promise<Reminder | undefined> {
    const dataToUpdate: any = { ...updateReminder };
    
    if (updateReminder.triggerDate !== undefined) {
      dataToUpdate.triggerDate = typeof updateReminder.triggerDate === 'string'
        ? new Date(updateReminder.triggerDate)
        : updateReminder.triggerDate;
    }

    const result = await db.update(reminders)
      .set(dataToUpdate)
      .where(eq(reminders.id, id))
      .returning();
    return result[0];
  }

  async deleteReminder(id: string): Promise<boolean> {
    const result = await db.delete(reminders).where(eq(reminders.id, id));
    return result.rowCount ? result.rowCount > 0 : false;
  }

  async getTelegramSettings(userId: string): Promise<TelegramSettings | undefined> {
    const result = await db.select().from(telegramSettings).where(eq(telegramSettings.userId, userId));
    return result[0];
  }

  async getFirstTelegramSettings(): Promise<TelegramSettings | undefined> {
    const enabledResult = await db.select().from(telegramSettings)
      .where(eq(telegramSettings.enabled, true))
      .limit(1);
    if (enabledResult[0]) return enabledResult[0];
    
    const anyResult = await db.select().from(telegramSettings).limit(1);
    return anyResult[0];
  }

  async saveTelegramSettings(userId: string, settings: InsertTelegramSettings): Promise<TelegramSettings> {
    const existing = await this.getTelegramSettings(userId);
    
    if (existing) {
      const result = await db.update(telegramSettings)
        .set({
          chatId: settings.chatId,
          botToken: settings.botToken,
          enabled: settings.enabled !== undefined ? settings.enabled : existing.enabled,
          updatedAt: new Date(),
        })
        .where(eq(telegramSettings.userId, userId))
        .returning();
      return result[0];
    }
    
    const result = await db.insert(telegramSettings).values({
      userId: settings.userId,
      chatId: settings.chatId,
      botToken: settings.botToken,
      enabled: settings.enabled !== undefined ? settings.enabled : true,
    }).returning();
    return result[0];
  }

  async deleteTelegramSettings(userId: string): Promise<boolean> {
    const result = await db.delete(telegramSettings).where(eq(telegramSettings.userId, userId));
    return result.rowCount ? result.rowCount > 0 : false;
  }

  async copyTriggersToGroup(sourceServerId: string, targetGroupId: string): Promise<void> {
    const sourceServer = await this.getServer(sourceServerId);
    if (!sourceServer) {
      throw new Error("Source server not found");
    }

    const targetGroup = await this.getServerGroup(targetGroupId);
    if (!targetGroup) {
      throw new Error("Target group not found");
    }

    const sourceTriggers = await this.getTriggers(sourceServerId);
    const targetServers = await db.select().from(servers)
      .where(and(
        eq(servers.groupId, targetGroupId),
        drizzleSql`${servers.id} != ${sourceServerId}`
      ));

    for (const targetServer of targetServers) {
      const existingTriggers = await this.getTriggers(targetServer.id);
      
      for (const sourceTrigger of sourceTriggers) {
        const exists = existingTriggers.some(t => 
          t.name === sourceTrigger.name &&
          t.metricType === sourceTrigger.metricType &&
          t.condition === sourceTrigger.condition &&
          t.threshold === sourceTrigger.threshold
        );

        if (!exists) {
          await this.createTrigger({
            serverId: targetServer.id,
            name: sourceTrigger.name,
            metricType: sourceTrigger.metricType,
            condition: sourceTrigger.condition,
            threshold: sourceTrigger.threshold,
            duration: sourceTrigger.duration,
            enabled: sourceTrigger.enabled,
            telegramEnabled: sourceTrigger.telegramEnabled,
            schedule: sourceTrigger.schedule,
            recoveryNotification: sourceTrigger.recoveryNotification,
          });
        }
      }
    }
  }

  async getTopProblematicServers(limit: number, period: string): Promise<TopProblematicServer[]> {
    const now = Date.now();
    let periodInMs: number;

    switch (period) {
      case '7d':
        periodInMs = 7 * 24 * 60 * 60 * 1000;
        break;
      case '30d':
        periodInMs = 30 * 24 * 60 * 60 * 1000;
        break;
      default:
        periodInMs = 7 * 24 * 60 * 60 * 1000;
    }

    const cutoffDate = new Date(now - periodInMs);

    const results = await db
      .select({
        id: servers.id,
        name: servers.name,
        hostname: servers.hostname,
        apiKey: servers.apiKey,
        status: servers.status,
        lastSeen: servers.lastSeen,
        createdAt: servers.createdAt,
        groupId: servers.groupId,
        alertCount: drizzleSql<number>`CAST(COUNT(${alertHistory.id}) AS INTEGER)`,
      })
      .from(alertHistory)
      .innerJoin(servers, eq(alertHistory.serverId, servers.id))
      .where(gte(alertHistory.firedAt, cutoffDate))
      .groupBy(servers.id)
      .orderBy(desc(drizzleSql`COUNT(${alertHistory.id})`))
      .limit(limit);

    return results as TopProblematicServer[];
  }

  async createScript(data: InsertScript): Promise<Script> {
    const result = await db.insert(scripts).values(data).returning();
    return result[0];
  }

  async getScripts(): Promise<Script[]> {
    return db.select()
      .from(scripts)
      .orderBy(desc(scripts.createdAt));
  }

  async getScript(id: string): Promise<Script | undefined> {
    const [script] = await db.select()
      .from(scripts)
      .where(eq(scripts.id, id));
    return script;
  }

  async updateScript(id: string, data: UpdateScript): Promise<Script> {
    const result = await db.update(scripts)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(scripts.id, id))
      .returning();
    
    if (!result[0]) {
      throw new Error("Script not found");
    }
    return result[0];
  }

  async deleteScript(id: string): Promise<void> {
    const result = await db.delete(scripts)
      .where(eq(scripts.id, id))
      .returning();
    
    if (!result[0]) {
      throw new Error("Script not found");
    }
  }

  async createAuditLog(log: InsertAuditLog): Promise<AuditLog> {
    const result = await db.insert(auditLogs).values(log).returning();
    return result[0];
  }

  async getAuditLogs(filters?: { userId?: string; entity?: string; limit?: number; offset?: number }): Promise<AuditLog[]> {
    const conditions = [];
    
    if (filters?.userId) {
      conditions.push(eq(auditLogs.userId, filters.userId));
    }
    if (filters?.entity) {
      conditions.push(eq(auditLogs.entity, filters.entity));
    }
    
    let query = db.select().from(auditLogs);
    
    if (conditions.length > 0) {
      query = query.where(and(...conditions));
    }
    
    query = query.orderBy(desc(auditLogs.timestamp));
    
    if (filters?.offset) {
      query = query.offset(filters.offset);
    }
    if (filters?.limit) {
      query = query.limit(filters.limit);
    }
    
    return await query;
  }
}

const storageType = process.env.DATABASE_URL ? 'PostgreSQL' : 'Memory';
console.log(`[Storage] Using ${storageType} storage`);
export const storage = process.env.DATABASE_URL ? new PgStorage() : new MemStorage();
