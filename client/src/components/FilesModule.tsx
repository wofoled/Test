import { useState, useRef, useMemo, useEffect, memo, useCallback } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Plus, Trash2, Download, Search, File as FileIcon, FileText, FileImage, FileVideo, FileAudio, FileArchive, Eye, Save, Folder, Link2, Globe } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SkeletonCard } from "@/components/ui/skeleton";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useVirtualizedList } from "@/hooks/useVirtualizedList";
import { useDebounce } from "@/hooks/useDebounce";
import type { File as FileType, FileCategory } from "@shared/schema";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { motion } from "framer-motion";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ImageGallery } from "./ImageGallery";

interface FilesModuleProps {
  selectedCategoryId: string | null;
}

interface VerifiedCategory {
  id: string;
  verified: boolean;
}

interface FileCardProps {
  file: FileType;
  columns: number;
  onView: (file: FileType) => void;
  onDownload: (file: FileType) => void;
  onDelete: (id: string) => void;
}

const FileCard = memo(function FileCard({ file, columns, onView, onDownload, onDelete }: FileCardProps) {
  const Icon = getFileIcon(file.type);
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const publicUrl = `${window.location.origin}/api/files/${file.id}/download`;

  const togglePublicMutation = useMutation({
    mutationFn: async (isPublic: boolean) => {
      return apiRequest("PATCH", `/api/files/${file.id}`, { isPublic });
    },
    onSuccess: (_, isPublic) => {
      queryClient.invalidateQueries({ queryKey: ["/api/files"] });
      toast({
        title: isPublic ? "Файл сделан публичным" : "Файл сделан приватным",
        description: isPublic 
          ? "Теперь файл доступен по публичной ссылке" 
          : "Файл больше не доступен публично",
      });
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось изменить статус файла",
        variant: "destructive",
      });
    },
  });

  const copyToClipboard = () => {
    navigator.clipboard.writeText(publicUrl);
    setCopied(true);
    toast({
      title: "Ссылка скопирована",
      description: "Публичная ссылка на файл скопирована в буфер обмена",
    });
    setTimeout(() => setCopied(false), 2000);
  };
  
  return (
    <Card
      className="hover-elevate flex flex-col"
      style={{ 
        minWidth: '0',
        width: columns === 1 ? '100%' : `calc(${100 / columns}% - ${(columns - 1) * 16 / columns}px)`,
      }}
      data-testid={`card-file-${file.id}`}
    >
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-3 pb-1 flex-shrink-0">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <div className="w-10 h-10 rounded-md bg-muted flex items-center justify-center flex-shrink-0">
            <Icon className="w-5 h-5 text-muted-foreground" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <CardTitle className="text-base truncate">
                {file.name}
              </CardTitle>
              {file.isPublic && (
                <span title="Публичный доступ">
                  <Globe className="w-4 h-4 text-primary shrink-0" />
                </span>
              )}
            </div>
            <CardDescription className="text-xs mt-1 truncate">
              {formatFileSize(file.size)} • {new Date(file.uploadedAt).toLocaleDateString("ru-RU")}
            </CardDescription>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Switch
            id={`public-${file.id}`}
            checked={file.isPublic}
            onCheckedChange={(checked) => togglePublicMutation.mutate(checked)}
            disabled={togglePublicMutation.isPending}
            data-testid={`switch-public-${file.id}`}
          />
        </div>
      </CardHeader>
      <CardContent className="pt-0 pb-1 px-3 space-y-0.5 flex flex-col">
        {file.isPublic && (
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={copyToClipboard}
            data-testid={`button-copy-link-${file.id}`}
          >
            <Link2 className="w-4 h-4 mr-2 shrink-0" />
            <span className="truncate">{copied ? "Скопировано!" : "Копировать ссылку"}</span>
          </Button>
        )}

        {(file.autoCategory === "image" || file.autoCategory === "video" || file.autoCategory === "text" || file.autoCategory === "archive") && (
          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            onClick={() => onView(file)}
            data-testid={`button-view-file-${file.id}`}
          >
            <Eye className="w-4 h-4 mr-2 shrink-0" />
            <span className="truncate">Просмотр</span>
          </Button>
        )}
        
        <Button
          variant="secondary"
          size="sm"
          className="w-full"
          onClick={() => onDownload(file)}
          data-testid={`button-download-file-${file.id}`}
        >
          <Download className="w-4 h-4 mr-2 shrink-0" />
          <span className="truncate">Скачать</span>
        </Button>
        
        <Button
          variant="outline"
          size="sm"
          className="w-full text-destructive hover:text-destructive"
          onClick={() => onDelete(file.id)}
          data-testid={`button-delete-file-${file.id}`}
        >
          <Trash2 className="w-4 h-4 mr-2 shrink-0" />
          <span className="truncate">Удалить</span>
        </Button>
      </CardContent>
    </Card>
  );
});

const getFileIcon = (type: string) => {
  if (type.startsWith("image/")) return FileImage;
  if (type.startsWith("video/")) return FileVideo;
  if (type.startsWith("audio/")) return FileAudio;
  if (type.includes("zip") || type.includes("rar") || type.includes("compressed")) return FileArchive;
  if (type.includes("text") || type.includes("document")) return FileText;
  return FileIcon;
};

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return (bytes / (1024 * 1024 * 1024)).toFixed(1) + " GB";
};

export default function FilesModule({ selectedCategoryId }: FilesModuleProps) {
  const { toast } = useToast();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(3);
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearchQuery = useDebounce(searchQuery, 300);
  const [isUploadDialogOpen, setIsUploadDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [fileToDelete, setFileToDelete] = useState<string | null>(null);
  const [viewerFile, setViewerFile] = useState<FileType | null>(null);
  const [activeTab, setActiveTab] = useState<string>("all");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [textContent, setTextContent] = useState<string>("");
  const [isEditingText, setIsEditingText] = useState(false);
  const [archiveContents, setArchiveContents] = useState<any[]>([]);
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [pendingCategoryId, setPendingCategoryId] = useState<string | null>(null);
  const [categoryPassword, setCategoryPassword] = useState("");
  const [verifiedCategories, setVerifiedCategories] = useState<Map<string, boolean>>(new Map());
  const [selectedCategory, setSelectedCategory] = useState<any>(null);

  const { data: allFiles = [], isLoading } = useQuery<FileType[]>({
    queryKey: ["/api/files"],
  });

  const { data: categoryData } = useQuery<FileCategory>({
    queryKey: ["/api/file-categories", selectedCategoryId],
    enabled: !!selectedCategoryId,
  });

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;

    const updateColumns = () => {
      const containerWidth = container.offsetWidth;
      const cardWidth = 190;
      const gap = 12;
      const cols = Math.max(1, Math.floor((containerWidth + gap) / (cardWidth + gap)));
      setColumns(cols);
    };

    const resizeObserver = new ResizeObserver(updateColumns);
    resizeObserver.observe(container);
    updateColumns();

    return () => {
      resizeObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    if (categoryData) {
      setSelectedCategory(categoryData);
      const hasPassword = !!categoryData.password;
      const isVerified = verifiedCategories.has(selectedCategoryId!) && verifiedCategories.get(selectedCategoryId!);
      const shouldShowPassword = hasPassword && !isVerified;
      
      console.log(`[Category] Category ${selectedCategoryId}:`, { hasPassword, isVerified, shouldShowPassword });
      setPasswordDialogOpen(shouldShowPassword);
    }
  }, [categoryData, selectedCategoryId, verifiedCategories]);

  const filteredFiles = useMemo(() => {
    let files = selectedCategoryId
      ? allFiles.filter(file => file.categoryId === selectedCategoryId)
      : allFiles.filter(file => file.categoryId === null);

    if (activeTab !== "all" && !selectedCategoryId) {
      files = files.filter(file => file.autoCategory === activeTab);
    }

    if (debouncedSearchQuery) {
      files = files.filter(file =>
        file.name.toLowerCase().includes(debouncedSearchQuery.toLowerCase())
      );
    }
    return files;
  }, [allFiles, selectedCategoryId, activeTab, debouncedSearchQuery]);

  const { virtualItems, totalSize, getItemsForRow } = useVirtualizedList({
    items: filteredFiles,
    itemHeight: 180,
    containerRef: scrollRef,
    overscan: 8,
    columns,
  });

  const uploadFileMutation = useMutation({
    mutationFn: async (files: File[]) => {
      const totalFiles = files.length;
      let completedFiles = 0;

      const promises = files.map(async (file, index) => {
        return new Promise((resolve, reject) => {
          const formData = new FormData();
          formData.append("file", file);
          if (selectedCategoryId) {
            formData.append("categoryId", selectedCategoryId);
          }

          const xhr = new XMLHttpRequest();

          xhr.upload.addEventListener("progress", (e) => {
            if (e.lengthComputable) {
              const fileProgress = (e.loaded / e.total) * 100;
              const totalProgress = ((completedFiles + (fileProgress / 100)) / totalFiles) * 100;
              setUploadProgress(Math.round(totalProgress));
            }
          });

          xhr.addEventListener("load", () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              completedFiles++;
              setUploadProgress(Math.round((completedFiles / totalFiles) * 100));
              try {
                resolve(JSON.parse(xhr.responseText));
              } catch (e) {
                reject(new Error("Failed to parse response"));
              }
            } else {
              reject(new Error("Failed to upload file"));
            }
          });

          xhr.addEventListener("error", () => {
            reject(new Error("Failed to upload file"));
          });

          xhr.open("POST", "/api/files");
          xhr.send(formData);
        });
      });

      return Promise.all(promises);
    },
    onMutate: async (files: File[]) => {
      await queryClient.cancelQueries({ queryKey: ["/api/files"] });
      const previousFiles = queryClient.getQueryData<FileType[]>(["/api/files"]);
      
      const getAutoCategory = (type: string): string => {
        if (type.startsWith("image/")) return "image";
        if (type.startsWith("video/")) return "video";
        if (type.startsWith("audio/")) return "audio";
        if (type.includes("zip") || type.includes("rar") || type.includes("compressed")) return "archive";
        if (type.includes("text") || type.includes("document")) return "text";
        return "other";
      };
      
      const optimisticFiles: FileType[] = files.map((file) => ({
        id: `temp-${Date.now()}-${Math.random()}`,
        name: file.name,
        size: file.size,
        type: file.type,
        autoCategory: getAutoCategory(file.type),
        filePath: `/uploads/temp/${file.name}`,
        categoryId: selectedCategoryId,
        isPublic: false,
        uploadedAt: new Date(),
      }));
      
      queryClient.setQueryData<FileType[]>(["/api/files"], (old) =>
        old ? [...old, ...optimisticFiles] : optimisticFiles
      );
      
      return { previousFiles };
    },
    onError: (err, files, context) => {
      if (context?.previousFiles) {
        queryClient.setQueryData(["/api/files"], context.previousFiles);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось загрузить файлы",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      setTimeout(() => {
        setIsUploadDialogOpen(false);
        setUploadProgress(0);
      }, 500);
      toast({
        title: "Файлы загружены",
        description: "Файлы успешно загружены в систему",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/files"] });
    },
  });

  const deleteFileMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/files/${id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        throw new Error("Failed to delete file");
      }
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["/api/files"] });
      const previousFiles = queryClient.getQueryData<FileType[]>(["/api/files"]);
      
      queryClient.setQueryData<FileType[]>(["/api/files"], (old) =>
        old ? old.filter((file) => file.id !== id) : []
      );
      
      return { previousFiles };
    },
    onError: (err, id, context) => {
      if (context?.previousFiles) {
        queryClient.setQueryData(["/api/files"], context.previousFiles);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось удалить файл",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      toast({
        title: "Файл удалён",
        description: "Файл успешно удалён",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/files"] });
    },
  });

  const handleFileUpload = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    uploadFileMutation.mutate(Array.from(files));
  }, [uploadFileMutation]);

  const handleDelete = useCallback((id: string) => {
    setFileToDelete(id);
    setDeleteDialogOpen(true);
  }, []);

  const confirmDelete = () => {
    if (fileToDelete) {
      deleteFileMutation.mutate(fileToDelete);
    }
    setDeleteDialogOpen(false);
    setFileToDelete(null);
  };

  const handleView = useCallback(async (file: FileType) => {
    if (file.autoCategory === "image") {
      const imageFiles = filteredFiles.filter(f => f.autoCategory === "image");
      const index = imageFiles.findIndex(f => f.id === file.id);
      setGalleryIndex(index >= 0 ? index : 0);
      setIsGalleryOpen(true);
      return;
    }

    setTextContent("");
    setArchiveContents([]);
    setIsEditingText(false);

    if (file.autoCategory === "text") {
      try {
        const response = await fetch(`/api/files/${file.id}/text-content`);
        if (response.ok) {
          const data = await response.json();
          setTextContent(data.content);
          setViewerFile(file);
        } else {
          toast({
            title: "Ошибка",
            description: "Не удалось загрузить текстовый файл",
            variant: "destructive",
          });
        }
      } catch (error) {
        console.error("Failed to load text content:", error);
        toast({
          title: "Ошибка",
          description: "Не удалось загрузить текстовый файл",
          variant: "destructive",
        });
      }
    } else if (file.autoCategory === "archive") {
      try {
        const response = await fetch(`/api/files/${file.id}/archive-contents`);
        if (response.ok) {
          const data = await response.json();
          setArchiveContents(data);
          setViewerFile(file);
        } else {
          const errorData = await response.json();
          if (errorData.unsupported) {
            toast({
              title: "Формат не поддерживается",
              description: errorData.message,
              variant: "destructive",
            });
          }
        }
      } catch (error) {
        console.error("Failed to load archive contents:", error);
        toast({
          title: "Ошибка",
          description: "Не удалось прочитать архив",
          variant: "destructive",
        });
      }
    } else {
      setViewerFile(file);
    }
  }, [filteredFiles, toast]);

  const handleDownload = useCallback((file: FileType) => {
    window.open(`/api/files/${file.id}/download`, '_blank');
  }, []);

  const verifyPasswordMutation = useMutation({
    mutationFn: async (password: string) => {
      if (!selectedCategoryId) throw new Error("No category selected");
      console.log(`[verifyPassword] Sending password for category ${selectedCategoryId}`);
      const response = await apiRequest("POST", `/api/file-categories/${selectedCategoryId}/verify-password`, { password });
      return await response.json();
    },
    onSuccess: (data: any) => {
      console.log(`[verifyPassword] Response received:`, data);
      if (data.valid) {
        console.log(`[verifyPassword] Password is valid, unlocking category`);
        setVerifiedCategories(new Map(verifiedCategories).set(selectedCategoryId!, true));
        setPasswordDialogOpen(false);
        setCategoryPassword("");
        toast({
          title: "Успешно",
          description: "Категория разблокирована",
        });
      } else {
        console.log(`[verifyPassword] Password is invalid`);
        toast({
          title: "Ошибка",
          description: "Неправильный пароль",
          variant: "destructive",
        });
      }
    },
    onError: (error) => {
      console.error(`[verifyPassword] Error:`, error);
      toast({
        title: "Ошибка",
        description: "Не удалось проверить пароль",
        variant: "destructive",
      });
    },
  });

  const handleVerifyPassword = () => {
    if (!categoryPassword.trim()) {
      toast({
        title: "Ошибка",
        description: "Введите пароль",
        variant: "destructive",
      });
      return;
    }
    verifyPasswordMutation.mutate(categoryPassword);
  };

  const isCategoryProtected = !!(selectedCategory?.password && !verifiedCategories.get(selectedCategoryId!));

  const saveTextContentMutation = useMutation({
    mutationFn: async ({ fileId, content }: { fileId: string; content: string }) => {
      return apiRequest("PUT", `/api/files/${fileId}/text-content`, { content });
    },
    onSuccess: () => {
      setIsEditingText(false);
      toast({
        title: "Файл сохранён",
        description: "Изменения успешно сохранены",
      });
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось сохранить файл",
        variant: "destructive",
      });
    },
  });

  const handleSaveText = () => {
    if (viewerFile) {
      saveTextContentMutation.mutate({ fileId: viewerFile.id, content: textContent });
    }
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
    return (bytes / (1024 * 1024 * 1024)).toFixed(1) + " GB";
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-3 sm:mb-4 md:mb-6 gap-2 sm:gap-3 md:gap-4 px-2 sm:px-3 md:px-4 pt-2 sm:pt-3 md:pt-4 shrink-0 flex-wrap">
        <div className="flex-1 w-full sm:w-auto sm:max-w-md">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Поиск файлов..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
              data-testid="input-search-files"
            />
          </div>
        </div>
        <Dialog open={isUploadDialogOpen} onOpenChange={setIsUploadDialogOpen}>
          <DialogTrigger asChild>
            <Button data-testid="button-add-file" className="w-full sm:w-auto">
              <Plus className="w-4 h-4 mr-2" />
              <span className="hidden sm:inline">Загрузить файл</span>
              <span className="sm:hidden">Загрузить</span>
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Загрузить файлы</DialogTitle>
              <DialogDescription>
                Выберите файлы для загрузки в систему
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 space-y-4">
              <Input
                type="file"
                multiple
                onChange={handleFileUpload}
                disabled={uploadFileMutation.isPending}
                data-testid="input-file-upload"
              />
              {uploadFileMutation.isPending && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ type: "spring", stiffness: 300, damping: 25 }}
                  className="space-y-2"
                  data-testid="upload-progress-container"
                >
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Загрузка файлов...</span>
                    <motion.span
                      key={uploadProgress}
                      initial={{ scale: 0.8, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ type: "spring", stiffness: 400, damping: 20 }}
                      className="font-medium"
                      data-testid="upload-progress-percentage"
                    >
                      {uploadProgress}%
                    </motion.span>
                  </div>
                  <Progress 
                    value={uploadProgress} 
                    className="h-2"
                    data-testid="upload-progress-bar"
                  />
                </motion.div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {!selectedCategoryId && (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="mb-3 sm:mb-4 px-2 sm:px-3 md:px-4 shrink-0">
          <div className="overflow-x-auto pb-1 -mb-1">
            <TabsList className="inline-flex w-auto min-w-full sm:min-w-0">
              <TabsTrigger value="all" data-testid="tab-all-files" className="text-xs sm:text-sm">Все</TabsTrigger>
              <TabsTrigger value="image" data-testid="tab-image-files" className="text-xs sm:text-sm">Картинки</TabsTrigger>
              <TabsTrigger value="video" data-testid="tab-video-files" className="text-xs sm:text-sm">Видео</TabsTrigger>
              <TabsTrigger value="text" data-testid="tab-text-files" className="text-xs sm:text-sm">Текст</TabsTrigger>
              <TabsTrigger value="audio" data-testid="tab-audio-files" className="text-xs sm:text-sm">Аудио</TabsTrigger>
              <TabsTrigger value="archive" data-testid="tab-archive-files" className="text-xs sm:text-sm">Архивы</TabsTrigger>
              <TabsTrigger value="other" data-testid="tab-other-files" className="text-xs sm:text-sm">Другое</TabsTrigger>
            </TabsList>
          </div>
        </Tabs>
      )}

      {isCategoryProtected ? null : isLoading ? (
        <ScrollArea className="flex-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 md:gap-4 p-2 sm:p-3 md:p-4">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        </ScrollArea>
      ) : filteredFiles.length === 0 ? (
        <Card className="flex-1 flex items-center justify-center">
          <CardContent className="text-center py-12">
            <div className="w-16 h-16 rounded-full bg-muted mx-auto mb-4 flex items-center justify-center">
              <Plus className="w-8 h-8 text-muted-foreground" />
            </div>
            <CardTitle className="mb-2">Нет файлов</CardTitle>
            <CardDescription>
              {searchQuery
                ? "По вашему запросу ничего не найдено"
                : "Загрузите первый файл"}
            </CardDescription>
          </CardContent>
        </Card>
      ) : (
        <ScrollArea className="flex-1" ref={scrollRef}>
          <div style={{ position: 'relative' }}>
            {virtualItems.map((virtualItem) => {
              const rowItems = getItemsForRow(virtualItem.index);
              return (
                <div
                  key={virtualItem.index}
                  style={{
                    transform: `translateY(${virtualItem.start}px)`,
                  }}
                >
                  <div className="flex gap-2 px-1 py-1">
                    {rowItems.map((file) => (
                      <FileCard
                        key={file.id}
                        file={file}
                        columns={columns}
                        onView={handleView}
                        onDownload={handleDownload}
                        onDelete={handleDelete}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </ScrollArea>
      )}

      <Dialog open={!!viewerFile} onOpenChange={() => {
        setViewerFile(null);
        setIsEditingText(false);
      }}>
        <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-4xl max-h-[90vh]">
          <DialogHeader>
            <div className="flex items-center justify-between gap-4">
              <DialogTitle className="truncate">{viewerFile?.name}</DialogTitle>
              {viewerFile?.autoCategory === "text" && (
                <div className="flex gap-2 shrink-0">
                  {isEditingText ? (
                    <>
                      <Button
                        size="sm"
                        onClick={handleSaveText}
                        disabled={saveTextContentMutation.isPending}
                        data-testid="button-save-text"
                      >
                        <Save className="w-4 h-4 mr-2" />
                        Сохранить
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setIsEditingText(false);
                          if (viewerFile) {
                            handleView(viewerFile);
                          }
                        }}
                        data-testid="button-cancel-edit"
                      >
                        Отмена
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setIsEditingText(true)}
                      data-testid="button-edit-text"
                    >
                      Редактировать
                    </Button>
                  )}
                </div>
              )}
            </div>
            <DialogDescription className="sr-only">
              Просмотр содержимого файла
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="h-full md:h-auto md:max-h-[70vh]">
            {viewerFile && (
              <>
                {viewerFile.autoCategory === "video" && (
                  <video 
                    src={`/api/files/${viewerFile.id}/download`} 
                    controls 
                    className="w-full" 
                    data-testid="video-viewer"
                  />
                )}
                {viewerFile.autoCategory === "text" && (
                  <div className="space-y-2">
                    {isEditingText ? (
                      <Textarea
                        value={textContent}
                        onChange={(e) => setTextContent(e.target.value)}
                        className="font-mono text-sm min-h-[400px]"
                        data-testid="textarea-text-editor"
                      />
                    ) : (
                      <pre className="p-4 bg-muted rounded-md overflow-x-auto text-sm whitespace-pre-wrap break-words">
                        {textContent}
                      </pre>
                    )}
                  </div>
                )}
                {viewerFile.autoCategory === "archive" && (
                  <div className="space-y-4">
                    <div className="text-sm text-muted-foreground">
                      Содержимое архива: {archiveContents.length} файлов
                    </div>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Имя</TableHead>
                          <TableHead className="text-right">Размер</TableHead>
                          <TableHead className="text-right">Сжатый</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {archiveContents.map((entry, index) => (
                          <TableRow key={index}>
                            <TableCell className="font-mono text-sm">
                              <div className="flex items-center gap-2">
                                {entry.isDirectory ? (
                                  <Folder className="w-4 h-4 text-muted-foreground shrink-0" />
                                ) : (
                                  <FileIcon className="w-4 h-4 text-muted-foreground shrink-0" />
                                )}
                                <span className="truncate">{entry.name}</span>
                              </div>
                            </TableCell>
                            <TableCell className="text-right text-sm text-muted-foreground">
                              {entry.isDirectory ? "-" : formatFileSize(entry.size)}
                            </TableCell>
                            <TableCell className="text-right text-sm text-muted-foreground">
                              {entry.isDirectory ? "-" : formatFileSize(entry.compressedSize)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить файл?</AlertDialogTitle>
            <AlertDialogDescription>
              Это действие нельзя отменить. Файл будет удалён безвозвратно.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-file">Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} data-testid="button-confirm-delete-file">
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={passwordDialogOpen} onOpenChange={setPasswordDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Защищённая категория</DialogTitle>
            <DialogDescription>
              Эта категория защищена паролем. Введите пароль для доступа.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Input
              type="password"
              placeholder="Введите пароль"
              value={categoryPassword}
              onChange={(e) => setCategoryPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  handleVerifyPassword();
                }
              }}
              disabled={verifyPasswordMutation.isPending}
              data-testid="input-category-password-verify"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setPasswordDialogOpen(false);
                  setCategoryPassword("");
                }}
                disabled={verifyPasswordMutation.isPending}
                data-testid="button-cancel-password"
              >
                Отмена
              </Button>
              <Button
                onClick={handleVerifyPassword}
                disabled={verifyPasswordMutation.isPending}
                data-testid="button-verify-password"
              >
                Проверить
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {isCategoryProtected && !passwordDialogOpen && (
        <Card className="flex-1 flex items-center justify-center m-4">
          <CardContent className="text-center">
            <div className="text-muted-foreground mb-4">
              Категория защищена паролем
            </div>
            <Button
              onClick={() => setPasswordDialogOpen(true)}
              data-testid="button-unlock-category"
            >
              Разблокировать
            </Button>
          </CardContent>
        </Card>
      )}

      <ImageGallery
        images={filteredFiles
          .filter(f => f.autoCategory === "image")
          .map(f => ({
            id: f.id,
            name: f.name,
            url: `/api/files/${f.id}/download`
          }))}
        initialIndex={galleryIndex}
        isOpen={isGalleryOpen}
        onClose={() => setIsGalleryOpen(false)}
      />
    </div>
  );
}
