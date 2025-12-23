import React, { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Plus, Trash2, Edit, Eye, EyeOff, Copy, Search, ExternalLink, Loader2, ChevronDown, ChevronUp } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SkeletonTable } from "@/components/ui/skeleton";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { sanitizeText } from "@/lib/sanitize";
import { useDebounce } from "@/hooks/useDebounce";
import { useIsMobile } from "@/hooks/use-mobile";
import type { Site } from "@shared/schema";

interface SitesModuleProps {
  selectedCategoryId: string | null;
}

export default function SitesModule({ selectedCategoryId }: SitesModuleProps) {
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearchQuery = useDebounce(searchQuery, 300);
  const [selectedSite, setSelectedSite] = useState<Site | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [siteToDelete, setSiteToDelete] = useState<string | null>(null);
  const [visiblePasswords, setVisiblePasswords] = useState<Set<string>>(new Set());
  const [expandedComments, setExpandedComments] = useState<Set<string>>(new Set());
  const [editingSite, setEditingSite] = useState({
    title: "",
    url: "",
    username: "",
    password: "",
    comment: "",
    importance: 0,
  });

  const { data: allSites = [], isLoading, error } = useQuery<Site[]>({
    queryKey: ["/api/sites"],
  });

  const sites = selectedCategoryId
    ? allSites.filter(site => site.categoryId === selectedCategoryId)
    : allSites;

  const createSiteMutation = useMutation({
    mutationFn: async (siteData: { title: string; url: string; username: string; password: string; comment: string; importance: number; categoryId?: string | null }) => {
      return apiRequest("POST", "/api/sites", { ...siteData, categoryId: selectedCategoryId });
    },
    onMutate: async (newSite) => {
      await queryClient.cancelQueries({ queryKey: ["/api/sites"] });
      const previousSites = queryClient.getQueryData<Site[]>(["/api/sites"]);
      
      const optimisticSite: Site = {
        id: `temp-${Date.now()}`,
        title: newSite.title,
        url: newSite.url,
        username: newSite.username,
        password: newSite.password,
        comment: newSite.comment,
        importance: newSite.importance,
        categoryId: selectedCategoryId,
        createdAt: new Date(),
        order: 0,
      };
      
      queryClient.setQueryData<Site[]>(["/api/sites"], (old) =>
        old ? [...old, optimisticSite] : [optimisticSite]
      );
      
      return { previousSites };
    },
    onError: (err, newSite, context) => {
      if (context?.previousSites) {
        queryClient.setQueryData(["/api/sites"], context.previousSites);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось добавить сайт",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      setEditingSite({ title: "", url: "", username: "", password: "", comment: "", importance: 0 });
      setIsDialogOpen(false);
      toast({
        title: "Сайт добавлен",
        description: "Сайт успешно добавлен",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sites"] });
    },
  });

  const updateSiteMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: { title: string; url: string; username: string; password: string; comment: string; importance: number } }) => {
      return apiRequest("PATCH", `/api/sites/${id}`, data);
    },
    onMutate: async ({ id, data }) => {
      await queryClient.cancelQueries({ queryKey: ["/api/sites"] });
      const previousSites = queryClient.getQueryData<Site[]>(["/api/sites"]);
      
      queryClient.setQueryData<Site[]>(["/api/sites"], (old) =>
        old ? old.map((site) =>
          site.id === id
            ? { ...site, ...data }
            : site
        ) : []
      );
      
      return { previousSites };
    },
    onError: (err, variables, context) => {
      if (context?.previousSites) {
        queryClient.setQueryData(["/api/sites"], context.previousSites);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось обновить сайт",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      setEditingSite({ title: "", url: "", username: "", password: "", comment: "", importance: 0 });
      setSelectedSite(null);
      setIsDialogOpen(false);
      toast({
        title: "Сайт обновлён",
        description: "Изменения успешно сохранены",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sites"] });
    },
  });

  const deleteSiteMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest("DELETE", `/api/sites/${id}`);
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["/api/sites"] });
      const previousSites = queryClient.getQueryData<Site[]>(["/api/sites"]);
      
      queryClient.setQueryData<Site[]>(["/api/sites"], (old) =>
        old ? old.filter((site) => site.id !== id) : []
      );
      
      return { previousSites };
    },
    onError: (err, id, context) => {
      if (context?.previousSites) {
        queryClient.setQueryData(["/api/sites"], context.previousSites);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось удалить сайт",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      setSelectedSite(null);
      toast({
        title: "Сайт удалён",
        description: "Сайт успешно удалён",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sites"] });
    },
  });

  const filteredSites = sites
    .filter(site => {
      if (selectedCategoryId !== null) {
        return site.categoryId === selectedCategoryId;
      }
      return site.categoryId === null || site.categoryId === undefined;
    })
    .filter(
      (site) =>
        site.title.toLowerCase().includes(debouncedSearchQuery.toLowerCase()) ||
        site.url.toLowerCase().includes(debouncedSearchQuery.toLowerCase()) ||
        site.username.toLowerCase().includes(debouncedSearchQuery.toLowerCase())
    );

  const handleAddSite = () => {
    if (!editingSite.title.trim() || !editingSite.url.trim()) {
      toast({
        title: "Ошибка",
        description: "Заполните название и URL",
        variant: "destructive",
      });
      return;
    }
    createSiteMutation.mutate({
      ...editingSite,
      categoryId: selectedCategoryId,
    });
  };

  const handleDeleteSite = (id: string) => {
    setSiteToDelete(id);
    setDeleteDialogOpen(true);
  };

  const confirmDelete = () => {
    if (siteToDelete) {
      deleteSiteMutation.mutate(siteToDelete);
      setDeleteDialogOpen(false);
      setSiteToDelete(null);
    }
  };

  const handleEditSite = (site: Site) => {
    setEditingSite({
      title: site.title,
      url: site.url,
      username: site.username,
      password: site.password,
      comment: site.comment || "",
      importance: site.importance || 0,
    });
    setSelectedSite(site);
    setIsDialogOpen(true);
  };

  const handleUpdateSite = () => {
    if (!selectedSite || !editingSite.title.trim() || !editingSite.url.trim()) {
      toast({
        title: "Ошибка",
        description: "Заполните название и URL",
        variant: "destructive",
      });
      return;
    }
    updateSiteMutation.mutate({ id: selectedSite.id, data: editingSite });
  };

  const togglePasswordVisibility = (id: string) => {
    const newVisible = new Set(visiblePasswords);
    if (newVisible.has(id)) {
      newVisible.delete(id);
    } else {
      newVisible.add(id);
    }
    setVisiblePasswords(newVisible);
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast({
      title: "Скопировано",
      description: `${label} скопирован в буфер обмена`,
    });
  };

  const toggleCommentExpansion = (id: string) => {
    const newExpanded = new Set(expandedComments);
    if (newExpanded.has(id)) {
      newExpanded.delete(id);
    } else {
      newExpanded.add(id);
    }
    setExpandedComments(newExpanded);
  };

  const getImportanceColor = (importance: number) => {
    switch (importance) {
      case 2:
        return "bg-red-50 dark:bg-red-950/20 hover-elevate";
      case 1:
        return "bg-yellow-50 dark:bg-yellow-950/20 hover-elevate";
      default:
        return "hover-elevate";
    }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-3 sm:mb-4 md:mb-6 gap-2 sm:gap-3 md:gap-4 px-2 sm:px-3 md:px-4 pt-2 sm:pt-3 md:pt-4 shrink-0">
        <div className="flex-1 w-full sm:w-auto sm:max-w-md">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Поиск сайтов..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
              data-testid="input-search-sites"
            />
          </div>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button
              onClick={() => {
                setSelectedSite(null);
                setEditingSite({ title: "", url: "", username: "", password: "", comment: "", importance: 0 });
              }}
              data-testid="button-add-site"
              className="w-full sm:w-auto"
            >
              <Plus className="w-4 h-4 mr-2" />
              <span className="hidden sm:inline">Добавить сайт</span>
              <span className="sm:hidden">Добавить</span>
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {selectedSite ? "Редактировать сайт" : "Новый сайт"}
              </DialogTitle>
              <DialogDescription>
                {selectedSite
                  ? "Внесите изменения в данные сайта"
                  : "Добавьте новый сайт с учётными данными"}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={(e) => { e.preventDefault(); selectedSite ? handleUpdateSite() : handleAddSite(); }} className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="site-title">Название</Label>
                <Input
                  id="site-title"
                  placeholder="Например: Gmail"
                  value={editingSite.title}
                  onChange={(e) =>
                    setEditingSite({ ...editingSite, title: e.target.value })
                  }
                  data-testid="input-site-title"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="site-url">URL</Label>
                <Input
                  id="site-url"
                  type="url"
                  placeholder="https://example.com"
                  value={editingSite.url}
                  onChange={(e) =>
                    setEditingSite({ ...editingSite, url: e.target.value })
                  }
                  data-testid="input-site-url"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="site-username">Имя пользователя/Email</Label>
                <Input
                  id="site-username"
                  placeholder="user@example.com"
                  value={editingSite.username}
                  onChange={(e) =>
                    setEditingSite({ ...editingSite, username: e.target.value })
                  }
                  data-testid="input-site-username"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="site-password">Пароль</Label>
                <Input
                  id="site-password"
                  type="password"
                  placeholder="••••••••"
                  value={editingSite.password}
                  onChange={(e) =>
                    setEditingSite({ ...editingSite, password: e.target.value })
                  }
                  data-testid="input-site-password"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="site-importance">Важность</Label>
                <Select
                  value={editingSite.importance.toString()}
                  onValueChange={(value) =>
                    setEditingSite({ ...editingSite, importance: parseInt(value) })
                  }
                >
                  <SelectTrigger id="site-importance" data-testid="select-site-importance">
                    <SelectValue placeholder="Выберите уровень важности" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Обычная</SelectItem>
                    <SelectItem value="1">Средняя</SelectItem>
                    <SelectItem value="2">Высокая</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="site-comment">Комментарий</Label>
                <Textarea
                  id="site-comment"
                  placeholder="Добавьте комментарий к сайту..."
                  value={editingSite.comment}
                  onChange={(e) =>
                    setEditingSite({ ...editingSite, comment: e.target.value })
                  }
                  data-testid="textarea-site-comment"
                  rows={3}
                />
              </div>
              <Button
                type="submit"
                className="w-full"
                data-testid="button-save-site"
                disabled={createSiteMutation.isPending || updateSiteMutation.isPending}
              >
                {createSiteMutation.isPending || updateSiteMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Сохранение...
                  </>
                ) : (
                  selectedSite ? "Сохранить" : "Добавить"
                )}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {error ? (
        <Card className="flex-1 flex items-center justify-center">
          <CardContent className="text-center py-12">
            <CardTitle className="mb-2 text-destructive">Ошибка загрузки</CardTitle>
            <CardDescription>Не удалось загрузить сайты</CardDescription>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <Card className="flex-1 flex flex-col">
          <ScrollArea className="flex-1">
            <div className="p-4">
              <SkeletonTable rows={7} />
            </div>
          </ScrollArea>
        </Card>
      ) : filteredSites.length === 0 ? (
        <Card className="flex-1 flex items-center justify-center">
          <CardContent className="text-center py-12">
            <div className="w-16 h-16 rounded-full bg-muted mx-auto mb-4 flex items-center justify-center">
              <Plus className="w-8 h-8 text-muted-foreground" />
            </div>
            <CardTitle className="mb-2">Нет сайтов</CardTitle>
            <CardDescription>
              {searchQuery
                ? "По вашему запросу ничего не найдено"
                : "Добавьте свой первый сайт"}
            </CardDescription>
          </CardContent>
        </Card>
      ) : isMobile ? (
        <ScrollArea className="flex-1">
          <div className="grid grid-cols-1 gap-2 sm:gap-3 p-2 sm:p-3 md:p-4">
            {filteredSites.map((site) => (
              <Card key={site.id} className={`p-4 ${getImportanceColor(site.importance || 0)}`} data-testid={`card-site-${site.id}`}>
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="flex-1 min-w-0">
                    <h3 className="font-medium truncate" data-testid={`text-site-title-${site.id}`}>{sanitizeText(site.title)}</h3>
                    <a
                      href={site.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 text-sm text-primary hover:underline mt-1"
                      data-testid={`link-site-url-${site.id}`}
                    >
                      <span className="truncate">{site.url}</span>
                      <ExternalLink className="w-3 h-3 flex-shrink-0" />
                    </a>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleEditSite(site)}
                      data-testid={`button-edit-site-${site.id}`}
                      aria-label="Редактировать сайт"
                    >
                      <Edit className="w-4 h-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDeleteSite(site.id)}
                      data-testid={`button-delete-site-${site.id}`}
                      disabled={deleteSiteMutation.isPending}
                      aria-label="Удалить сайт"
                    >
                      <Trash2 className="w-4 h-4 text-destructive" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-2 text-sm">
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground min-w-[80px]">Логин:</span>
                    <span className="flex-1 truncate" data-testid={`text-username-${site.id}`}>{sanitizeText(site.username)}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => copyToClipboard(site.username, "Имя пользователя")}
                      data-testid={`button-copy-username-${site.id}`}
                      aria-label="Скопировать имя пользователя"
                    >
                      <Copy className="w-3 h-3" />
                    </Button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground min-w-[80px]">Пароль:</span>
                    <span className="flex-1 font-mono truncate" data-testid={`text-password-${site.id}`}>
                      {visiblePasswords.has(site.id) ? site.password : "••••••••"}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => togglePasswordVisibility(site.id)}
                      data-testid={`button-toggle-password-${site.id}`}
                      aria-label={visiblePasswords.has(site.id) ? "Скрыть пароль" : "Показать пароль"}
                    >
                      {visiblePasswords.has(site.id) ? (
                        <EyeOff className="w-3 h-3" />
                      ) : (
                        <Eye className="w-3 h-3" />
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => copyToClipboard(site.password, "Пароль")}
                      data-testid={`button-copy-password-${site.id}`}
                      aria-label="Скопировать пароль"
                    >
                      <Copy className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
                {site.comment && (
                  <div className="mt-3 pt-3 border-t">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => toggleCommentExpansion(site.id)}
                      className="w-full justify-between"
                      data-testid={`button-toggle-comment-${site.id}`}
                    >
                      <span>Комментарий</span>
                      {expandedComments.has(site.id) ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </Button>
                    {expandedComments.has(site.id) && (
                      <div className="text-sm text-muted-foreground bg-muted/50 p-3 rounded-md mt-2" data-testid={`text-comment-${site.id}`}>
                        {sanitizeText(site.comment)}
                      </div>
                    )}
                  </div>
                )}
              </Card>
            ))}
          </div>
        </ScrollArea>
      ) : (
        <Card className="flex-1 flex flex-col">
          <ScrollArea className="flex-1">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Название</TableHead>
                  <TableHead>URL</TableHead>
                  <TableHead>Имя пользователя</TableHead>
                  <TableHead>Пароль</TableHead>
                  <TableHead className="text-right">Действия</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredSites.map((site) => (
                  <React.Fragment key={site.id}>
                    <TableRow 
                      data-testid={`row-site-${site.id}`}
                      className={getImportanceColor(site.importance || 0)}
                    >
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          {sanitizeText(site.title)}
                          {site.comment && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleCommentExpansion(site.id);
                              }}
                              data-testid={`button-toggle-comment-${site.id}`}
                              aria-label={expandedComments.has(site.id) ? "Скрыть комментарий" : "Показать комментарий"}
                            >
                              {expandedComments.has(site.id) ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <a
                          href={site.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 text-primary hover:underline"
                          data-testid={`link-site-url-${site.id}`}
                        >
                          <span className="truncate max-w-[200px]">{site.url}</span>
                          <ExternalLink className="w-3 h-3 flex-shrink-0" />
                        </a>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className="truncate max-w-[150px]">{sanitizeText(site.username)}</span>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyToClipboard(site.username, "Имя пользователя");
                            }}
                            data-testid={`button-copy-username-${site.id}`}
                            aria-label="Скопировать имя пользователя"
                          >
                            <Copy className="w-3 h-3" />
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className="font-mono">
                            {visiblePasswords.has(site.id) ? site.password : "••••••••"}
                          </span>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePasswordVisibility(site.id);
                            }}
                            data-testid={`button-toggle-password-${site.id}`}
                            aria-label={visiblePasswords.has(site.id) ? "Скрыть пароль" : "Показать пароль"}
                          >
                            {visiblePasswords.has(site.id) ? (
                              <EyeOff className="w-3 h-3" />
                            ) : (
                              <Eye className="w-3 h-3" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyToClipboard(site.password, "Пароль");
                            }}
                            data-testid={`button-copy-password-${site.id}`}
                            aria-label="Скопировать пароль"
                          >
                            <Copy className="w-3 h-3" />
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleEditSite(site);
                            }}
                            data-testid={`button-edit-site-${site.id}`}
                            aria-label="Редактировать сайт"
                          >
                            <Edit className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteSite(site.id);
                            }}
                            data-testid={`button-delete-site-${site.id}`}
                            disabled={deleteSiteMutation.isPending}
                            aria-label="Удалить сайт"
                          >
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    {expandedComments.has(site.id) && site.comment && (
                      <TableRow className={getImportanceColor(site.importance || 0)}>
                        <TableCell colSpan={5} className="py-2">
                          <div className="text-sm text-muted-foreground bg-muted/50 p-3 rounded-md" data-testid={`text-comment-${site.id}`}>
                            <span className="font-semibold">Комментарий: </span>
                            {sanitizeText(site.comment)}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                ))}
              </TableBody>
            </Table>
          </ScrollArea>
        </Card>
      )}

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent data-testid="dialog-confirm-delete-site">
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить сайт?</AlertDialogTitle>
            <AlertDialogDescription>
              Это действие нельзя отменить. Сайт будет удалён безвозвратно.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-site">Отмена</AlertDialogCancel>
            <AlertDialogAction 
              onClick={confirmDelete}
              data-testid="button-confirm-delete-site"
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
