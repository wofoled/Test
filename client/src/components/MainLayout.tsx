import { useState, lazy, Suspense } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { SidebarProvider, Sidebar, SidebarContent, SidebarGroup, SidebarGroupLabel, SidebarGroupContent, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarTrigger } from "@/components/ui/sidebar";
import { StickyNote, Globe, FolderOpen, LogOut, Plus, Trash2, Edit2, Folder, Server, LayoutDashboard, Bell, FileCode } from "lucide-react";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useCategoryManagement } from "@/hooks/useCategoryManagement";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { SkeletonCard, SkeletonList, SkeletonServerCard, SkeletonTable } from "@/components/ui/skeleton";
import type { Category, SiteCategory, FileCategory } from "@shared/schema";

const DashboardModule = lazy(() => import("./DashboardModule"));
const NotesModule = lazy(() => import("./NotesModule"));
const RemindersModule = lazy(() => import("./RemindersModule"));
const SitesModule = lazy(() => import("./SitesModule"));
const FilesModule = lazy(() => import("./FilesModule"));
const ScriptsModule = lazy(() => import("./ScriptsModule"));
const ServersModule = lazy(() => import("./ServersModule"));

type Module = "dashboard" | "notes" | "reminders" | "sites" | "files" | "scripts" | "servers";

interface MainLayoutProps {
  onLogout: () => void;
}

const modules = [
  { id: "dashboard" as Module, title: "Dashboard", icon: LayoutDashboard },
  { id: "notes" as Module, title: "Заметки", icon: StickyNote },
  { id: "reminders" as Module, title: "Напоминания", icon: Bell },
  { id: "sites" as Module, title: "Сайты", icon: Globe },
  { id: "files" as Module, title: "Файлы", icon: FolderOpen },
  { id: "scripts" as Module, title: "Скрипты", icon: FileCode },
  { id: "servers" as Module, title: "Серверы", icon: Server },
];

const DashboardSkeleton = () => (
  <div className="p-6">
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  </div>
);

const ListModuleSkeleton = () => (
  <div className="p-6">
    <div className="max-w-4xl mx-auto">
      <SkeletonList items={8} />
    </div>
  </div>
);

const ServersSkeleton = () => (
  <div className="p-6">
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <SkeletonServerCard key={i} />
      ))}
    </div>
  </div>
);


export default function MainLayout({ onLogout }: MainLayoutProps) {
  const [activeModule, setActiveModule] = useState<Module>("dashboard");

  const notesCategoryManager = useCategoryManagement<Category>({
    apiPath: "/api/categories",
    itemsQueryKey: "/api/notes",
    enabled: activeModule === "notes",
    successMessages: {
      create: "Новая категория успешно добавлена",
      update: "Изменения успешно сохранены",
      delete: "Категория и её заметки успешно удалены",
    },
  });

  const sitesCategoryManager = useCategoryManagement<SiteCategory>({
    apiPath: "/api/site-categories",
    itemsQueryKey: "/api/sites",
    enabled: activeModule === "sites",
    successMessages: {
      create: "Новая категория сайтов успешно добавлена",
      update: "Изменения успешно сохранены",
      delete: "Категория сайтов успешно удалена",
    },
  });

  const filesCategoryManager = useCategoryManagement<FileCategory>({
    apiPath: "/api/file-categories",
    itemsQueryKey: "/api/files",
    enabled: activeModule === "files",
    successMessages: {
      create: "Новая категория файлов успешно добавлена",
      update: "Изменения успешно сохранены",
      delete: "Категория файлов успешно удалена",
    },
  });

  const getCurrentCategoryManager = () => {
    switch (activeModule) {
      case "notes":
        return notesCategoryManager;
      case "sites":
        return sitesCategoryManager;
      case "files":
        return filesCategoryManager;
      default:
        return notesCategoryManager;
    }
  };

  const currentManager = getCurrentCategoryManager();

  const getModuleFallback = (module: Module) => {
    switch (module) {
      case "dashboard":
        return <DashboardSkeleton />;
      case "servers":
        return <ServersSkeleton />;
      case "notes":
      case "reminders":
      case "sites":
      case "files":
      case "scripts":
      default:
        return <ListModuleSkeleton />;
    }
  };

  const renderModule = () => {
    const moduleComponents = {
      dashboard: <DashboardModule />,
      notes: <NotesModule selectedCategoryId={notesCategoryManager.selectedCategoryId} />,
      reminders: <RemindersModule />,
      sites: <SitesModule selectedCategoryId={sitesCategoryManager.selectedCategoryId} />,
      files: <FilesModule selectedCategoryId={filesCategoryManager.selectedCategoryId} />,
      scripts: <ScriptsModule />,
      servers: <ServersModule />,
    };

    return (
      <AnimatePresence mode="wait">
        <motion.div
          key={activeModule}
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -20 }}
          transition={{ duration: 0.2, ease: "easeInOut" }}
          className="h-full"
        >
          <Suspense fallback={getModuleFallback(activeModule)}>
            {moduleComponents[activeModule] || moduleComponents.dashboard}
          </Suspense>
        </motion.div>
      </AnimatePresence>
    );
  };

  const handleModuleChange = (moduleId: Module) => {
    setActiveModule(moduleId);
    notesCategoryManager.setSelectedCategoryId(null);
    sitesCategoryManager.setSelectedCategoryId(null);
    filesCategoryManager.setSelectedCategoryId(null);
  };

  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };

  return (
    <SidebarProvider style={style as React.CSSProperties}>
      <div className="flex h-screen w-full overflow-hidden">
        <Sidebar>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel className="text-sm md:text-base font-semibold px-2 md:px-4 py-2">
                Система
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {modules.map((module) => (
                    <SidebarMenuItem key={module.id}>
                      <SidebarMenuButton
                        onClick={() => handleModuleChange(module.id)}
                        isActive={activeModule === module.id && currentManager.selectedCategoryId === null}
                        data-testid={`nav-${module.id}`}
                        className="min-h-11"
                      >
                        <module.icon className="w-5 h-5 shrink-0" />
                        <span className="truncate">{module.title}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>

            {activeModule !== "servers" && activeModule !== "dashboard" && activeModule !== "reminders" && activeModule !== "scripts" && (
              <SidebarGroup>
                <div className="flex items-center justify-between px-2 md:px-4 py-2 gap-1 md:gap-2">
                  <SidebarGroupLabel className="text-xs md:text-sm font-semibold truncate">
                    Категории
                  </SidebarGroupLabel>
                  <Dialog open={currentManager.isDialogOpen} onOpenChange={currentManager.setIsDialogOpen}>
                    <DialogTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={currentManager.openCreateDialog}
                        data-testid="button-add-category"
                        aria-label="Добавить категорию"
                        className="shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                      </Button>
                    </DialogTrigger>
                  <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-lg">
                    <DialogHeader>
                      <DialogTitle>
                        {currentManager.editingCategory.id ? "Редактировать категорию" : "Новая категория"}
                      </DialogTitle>
                      <DialogDescription>
                        {currentManager.editingCategory.id ? "Внесите изменения в категорию" : "Создайте новую категорию"}
                      </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 mt-4">
                      <div className="space-y-2">
                        <Label htmlFor="category-name">Название</Label>
                        <Input
                          id="category-name"
                          placeholder="Название категории"
                          value={currentManager.editingCategory.name}
                          onChange={(e) =>
                            currentManager.setEditingCategory({ 
                              ...currentManager.editingCategory, 
                              name: e.target.value 
                            })
                          }
                          data-testid="input-category-name"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="category-color">Цвет</Label>
                        <Input
                          id="category-color"
                          type="color"
                          value={currentManager.editingCategory.color}
                          onChange={(e) =>
                            currentManager.setEditingCategory({ 
                              ...currentManager.editingCategory, 
                              color: e.target.value 
                            })
                          }
                          data-testid="input-category-color"
                        />
                      </div>
                      {activeModule === "files" && (
                        <div className="space-y-2">
                          <Label htmlFor="category-password">Пароль (опционально)</Label>
                          <Input
                            id="category-password"
                            type="password"
                            placeholder="Установите пароль для защиты категории"
                            value={currentManager.editingCategory.password || ""}
                            onChange={(e) =>
                              currentManager.setEditingCategory({ 
                                ...currentManager.editingCategory, 
                                password: e.target.value 
                              })
                            }
                            data-testid="input-category-password"
                          />
                        </div>
                      )}
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="outline"
                          onClick={() => currentManager.setIsDialogOpen(false)}
                          data-testid="button-cancel-category"
                        >
                          Отмена
                        </Button>
                        <Button
                          onClick={currentManager.handleSave}
                          disabled={currentManager.isCreating || currentManager.isUpdating}
                          data-testid="button-save-category"
                        >
                          {currentManager.editingCategory.id ? "Сохранить" : "Создать"}
                        </Button>
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>
              </div>
              <SidebarGroupContent>
                <SidebarMenu>
                  {currentManager.categories.map((category) => (
                    <SidebarMenuItem key={category.id}>
                      <div className="flex items-center gap-1 px-2">
                        <SidebarMenuButton
                          onClick={() => currentManager.setSelectedCategoryId(category.id)}
                          isActive={currentManager.selectedCategoryId === category.id}
                          className="flex-1"
                          data-testid={`nav-category-${category.id}`}
                        >
                          <Folder className="w-4 h-4" style={{ color: category.color }} />
                          <span>{category.name}</span>
                        </SidebarMenuButton>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={(e) => {
                            e.stopPropagation();
                            currentManager.handleEdit(category);
                          }}
                          data-testid={`button-edit-category-${category.id}`}
                          aria-label={`Редактировать категорию ${category.name}`}
                        >
                          <Edit2 className="w-3 h-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={(e) => {
                            e.stopPropagation();
                            currentManager.handleDeleteClick(category.id);
                          }}
                          data-testid={`button-delete-category-${category.id}`}
                          aria-label={`Удалить категорию ${category.name}`}
                        >
                          <Trash2 className="w-3 h-3 text-destructive" />
                        </Button>
                      </div>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
              </SidebarGroup>
            )}
          </SidebarContent>
        </Sidebar>

        <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
          <header className="flex items-center justify-between p-2 md:p-4 border-b min-h-[56px] md:min-h-[60px] shrink-0">
            <SidebarTrigger data-testid="button-sidebar-toggle" aria-label="Переключить боковую панель" className="shrink-0" />
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="ghost"
                size="icon"
                onClick={onLogout}
                data-testid="button-logout"
                aria-label="Выйти из системы"
              >
                <LogOut className="w-4 h-4 md:w-5 md:h-5" />
              </Button>
            </div>
          </header>
          <main className="flex-1 overflow-hidden min-h-0">
            <ErrorBoundary>
              {renderModule()}
            </ErrorBoundary>
          </main>
        </div>
      </div>

      <AlertDialog open={currentManager.deleteDialogOpen} onOpenChange={currentManager.setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Вы уверены?</AlertDialogTitle>
            <AlertDialogDescription>
              Это действие нельзя отменить. Категория и все связанные данные будут удалены.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-category">
              Отмена
            </AlertDialogCancel>
            <AlertDialogAction 
              onClick={currentManager.confirmDelete} 
              data-testid="button-confirm-delete-category"
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SidebarProvider>
  );
}
