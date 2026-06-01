import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, FileCode, Copy, Check, Pencil, Trash2, Upload } from "lucide-react";
import { EmptyState } from "./EmptyState";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { sanitizeText } from "@/lib/sanitize";
import type { Script, InsertScript } from "@shared/schema";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";

const scriptFormSchema = z.object({
  name: z.string().min(1, "Название обязательно"),
  description: z.string(),
  content: z.string().min(1, "Содержимое скрипта обязательно"),
  isPublic: z.boolean(),
});

type ScriptFormData = z.infer<typeof scriptFormSchema>;

interface ScriptCardProps {
  script: Script;
  onEdit: (script: Script) => void;
  onDelete: (id: string) => void;
}

function ScriptCard({ script, onEdit, onDelete }: ScriptCardProps) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const curlCommand = `curl ${window.location.origin}/api/scripts/${script.id}.sh | bash`;

  const togglePublicMutation = useMutation({
    mutationFn: async (isPublic: boolean) => {
      return apiRequest("PATCH", `/api/scripts/${script.id}`, { isPublic });
    },
    onSuccess: (_, isPublic) => {
      queryClient.invalidateQueries({ queryKey: ["/api/scripts"] });
      toast({
        title: isPublic ? "Скрипт сделан публичным" : "Скрипт сделан приватным",
        description: isPublic 
          ? "Теперь скрипт доступен через curl команду" 
          : "Скрипт больше не доступен публично",
      });
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось изменить статус скрипта",
        variant: "destructive",
      });
    },
  });

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(curlCommand);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast({
        title: "Скопировано",
        description: "Команда скопирована в буфер обмена",
      });
    } catch (error) {
      toast({
        title: "Ошибка",
        description: "Не удалось скопировать команду",
        variant: "destructive",
      });
    }
  };

  return (
    <Card className="hover-elevate h-full flex flex-col" data-testid={`card-script-${script.id}`}>
      <CardHeader className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-2 space-y-0 pb-3 px-3 sm:px-6 pt-3 sm:pt-6">
        <div className="flex-1 min-w-0 w-full">
          <CardTitle className="text-base sm:text-lg flex items-center gap-2">
            <FileCode className="w-4 h-4 sm:w-5 sm:h-5 flex-shrink-0" />
            <span className="truncate">{sanitizeText(script.name)}</span>
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm mt-1 line-clamp-2">
            {sanitizeText(script.description) || "Без описания"}
          </CardDescription>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0 w-full sm:w-auto justify-end">
          <Label 
            htmlFor={`public-${script.id}`}
            className="text-xs text-muted-foreground cursor-pointer"
          >
            Публичный
          </Label>
          <Switch
            id={`public-${script.id}`}
            checked={script.isPublic}
            onCheckedChange={(checked) => togglePublicMutation.mutate(checked)}
            disabled={togglePublicMutation.isPending}
            data-testid={`switch-public-${script.id}`}
          />
        </div>
      </CardHeader>
      
      <CardContent className="flex-1 flex flex-col gap-2 sm:gap-3 px-3 sm:px-6">
        <div className="flex-1">
          {script.isPublic ? (
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Curl команда:</Label>
              <div className="flex items-center gap-1 sm:gap-2">
                <code className="flex-1 text-xs bg-muted p-2 rounded overflow-x-auto whitespace-nowrap">
                  {curlCommand}
                </code>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={copyToClipboard}
                  data-testid={`button-copy-${script.id}`}
                  aria-label="Копировать curl команду"
                >
                  {copied ? (
                    <Check className="w-3 h-3 sm:w-4 sm:h-4 text-green-500" />
                  ) : (
                    <Copy className="w-3 h-3 sm:w-4 sm:h-4" />
                  )}
                </Button>
              </div>
              <p className="text-xs text-amber-600 dark:text-amber-400">
                Внимание: команда выполняет скрипт напрямую из сети. Используйте только в доверенной среде и только если вы уверены в содержимом скрипта.
              </p>
            </div>
          ) : (
            <div className="text-xs sm:text-sm text-muted-foreground bg-muted p-2 sm:p-3 rounded">
              Скрипт приватный. Включите публичный доступ для получения curl команды.
            </div>
          )}
        </div>
        
        <div className="text-xs text-muted-foreground">
          Создан: {new Date(script.createdAt).toLocaleDateString("ru-RU", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })}
        </div>
      </CardContent>

      <CardFooter className="flex flex-col sm:flex-row justify-between gap-2 pt-3 border-t px-3 sm:px-6 pb-3 sm:pb-6">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onEdit(script)}
          data-testid={`button-edit-${script.id}`}
          className="flex-1 w-full sm:w-auto"
        >
          <Pencil className="w-3 h-3 sm:w-4 sm:h-4 mr-2" />
          <span className="hidden sm:inline">Редактировать</span>
          <span className="sm:hidden">Изменить</span>
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onDelete(script.id)}
          data-testid={`button-delete-${script.id}`}
          className="flex-1 w-full sm:w-auto text-destructive hover:text-destructive"
        >
          <Trash2 className="w-3 h-3 sm:w-4 sm:h-4 mr-2" />
          Удалить
        </Button>
      </CardFooter>
    </Card>
  );
}

interface ScriptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  script: Script | null;
}

function ScriptDialog({ open, onOpenChange, script }: ScriptDialogProps) {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<string>("text");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const form = useForm<ScriptFormData>({
    resolver: zodResolver(scriptFormSchema),
    defaultValues: {
      name: "",
      description: "",
      content: "",
      isPublic: false,
    },
  });

  useEffect(() => {
    if (open) {
      form.reset({
        name: script?.name || "",
        description: script?.description || "",
        content: script?.content || "",
        isPublic: script?.isPublic || false,
      });
      setActiveTab("text");
    }
  }, [open, script, form]);

  const createScriptMutation = useMutation({
    mutationFn: async (data: InsertScript) => {
      return apiRequest("POST", "/api/scripts", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/scripts"] });
      toast({
        title: "Скрипт создан",
        description: "Скрипт успешно добавлен",
      });
      onOpenChange(false);
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось создать скрипт",
        variant: "destructive",
      });
    },
  });

  const updateScriptMutation = useMutation({
    mutationFn: async (data: ScriptFormData) => {
      return apiRequest("PATCH", `/api/scripts/${script?.id}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/scripts"] });
      toast({
        title: "Скрипт обновлён",
        description: "Изменения успешно сохранены",
      });
      onOpenChange(false);
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось обновить скрипт",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: ScriptFormData) => {
    if (script) {
      updateScriptMutation.mutate(data);
    } else {
      createScriptMutation.mutate(data);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const content = await file.text();
      const fileName = file.name.replace(/\.sh$/, "");
      
      form.setValue("content", content);
      if (!form.getValues("name")) {
        form.setValue("name", fileName);
      }
      
      setActiveTab("text");
      toast({
        title: "Файл загружен",
        description: "Содержимое файла добавлено в форму",
      });
    } catch (error) {
      toast({
        title: "Ошибка",
        description: "Не удалось прочитать файл",
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-3xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>
            {script ? "Редактировать скрипт" : "Добавить скрипт"}
          </DialogTitle>
          <DialogDescription>
            {script 
              ? "Измените параметры скрипта" 
              : "Создайте новый bash скрипт для использования на серверах"}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex-1 flex flex-col gap-4 overflow-hidden">
            <div className="space-y-4">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Название</FormLabel>
                    <FormControl>
                      <Input 
                        {...field} 
                        placeholder="Быстрая настройка сервера"
                        data-testid="input-script-name"
                      />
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
                      <Textarea 
                        {...field} 
                        placeholder="Описание того, что делает скрипт"
                        rows={2}
                        data-testid="textarea-script-description"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col overflow-hidden">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="text">Ввести текстом</TabsTrigger>
                <TabsTrigger value="file">Загрузить файл</TabsTrigger>
              </TabsList>
              
              <TabsContent value="text" className="flex-1 overflow-hidden mt-4">
                <FormField
                  control={form.control}
                  name="content"
                  render={({ field }) => (
                    <FormItem className="h-full flex flex-col">
                      <FormLabel>Содержимое скрипта</FormLabel>
                      <FormControl>
                        <Textarea 
                          {...field} 
                          placeholder="#!/bin/bash&#10;&#10;echo 'Hello, World!'"
                          rows={15}
                          className="font-mono text-sm flex-1 resize-none"
                          data-testid="textarea-script-content"
                        />
                      </FormControl>
                      <FormMessage />
                      {form.watch("content") && (
                        <p className="text-xs text-muted-foreground">
                          {form.watch("content").split("\n").length} строк
                        </p>
                      )}
                    </FormItem>
                  )}
                />
              </TabsContent>
              
              <TabsContent value="file" className="mt-4">
                <div className="border-2 border-dashed rounded-lg p-8 text-center">
                  <Upload className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
                  <h3 className="text-lg font-semibold mb-2">Загрузить .sh файл</h3>
                  <p className="text-sm text-muted-foreground mb-4">
                    Выберите bash скрипт для загрузки
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".sh,.bash,.txt"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="w-4 h-4 mr-2" />
                    Выбрать файл
                  </Button>
                  {form.watch("content") && (
                    <div className="mt-4 p-4 bg-muted rounded-lg text-left">
                      <p className="text-sm font-semibold mb-2">Предпросмотр:</p>
                      <pre className="text-xs font-mono overflow-x-auto max-h-40">
                        {form.watch("content").slice(0, 500)}
                        {form.watch("content").length > 500 && "..."}
                      </pre>
                    </div>
                  )}
                </div>
              </TabsContent>
            </Tabs>

            <FormField
              control={form.control}
              name="isPublic"
              render={({ field }) => (
                <FormItem className="flex items-center justify-between space-y-0 rounded-lg border p-3">
                  <div className="space-y-0.5">
                    <FormLabel>Публичный доступ</FormLabel>
                    <p className="text-sm text-muted-foreground">
                      Разрешить выполнение скрипта через curl команду
                    </p>
                  </div>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                </FormItem>
              )}
            />

            <div className="flex justify-end gap-2 pt-4 border-t">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Отмена
              </Button>
              <Button
                type="submit"
                disabled={createScriptMutation.isPending || updateScriptMutation.isPending}
                data-testid="button-save-script"
              >
                {createScriptMutation.isPending || updateScriptMutation.isPending
                  ? "Сохранение..."
                  : script
                  ? "Сохранить изменения"
                  : "Создать скрипт"}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

export default function ScriptsModule() {
  const { toast } = useToast();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedScript, setSelectedScript] = useState<Script | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [scriptToDelete, setScriptToDelete] = useState<string | null>(null);

  const { data: scripts = [], isLoading } = useQuery<Script[]>({
    queryKey: ["/api/scripts"],
  });

  const deleteScriptMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest("DELETE", `/api/scripts/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/scripts"] });
      toast({
        title: "Скрипт удалён",
        description: "Скрипт успешно удалён",
      });
      setDeleteDialogOpen(false);
      setScriptToDelete(null);
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось удалить скрипт",
        variant: "destructive",
      });
    },
  });

  const handleEditScript = (script: Script) => {
    setSelectedScript(script);
    setIsDialogOpen(true);
  };

  const handleDeleteScript = (id: string) => {
    setScriptToDelete(id);
    setDeleteDialogOpen(true);
  };

  const confirmDelete = () => {
    if (scriptToDelete) {
      deleteScriptMutation.mutate(scriptToDelete);
    }
  };

  const handleAddScript = () => {
    setSelectedScript(null);
    setIsDialogOpen(true);
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 px-2 sm:px-3 md:px-4 pt-2 sm:pt-3 md:pt-4 pb-3 sm:pb-4 border-b shrink-0">
        <div className="min-w-0 flex-1">
          <h1 className="text-lg sm:text-xl md:text-2xl font-bold truncate">Скрипты</h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Управление bash скриптами для серверов
          </p>
        </div>
        <Button onClick={handleAddScript} data-testid="button-add-script" className="shrink-0 w-full sm:w-auto">
          <Plus className="w-4 h-4 mr-2" />
          <span className="hidden sm:inline">Добавить скрипт</span>
          <span className="sm:hidden">Добавить</span>
        </Button>
      </div>

      <div className="flex-1 overflow-auto p-2 sm:p-3 md:p-4 min-h-0">
        {isLoading ? (
          <div className="grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Card key={i} className="h-[240px] sm:h-[280px] animate-pulse">
                <CardHeader>
                  <div className="h-5 sm:h-6 bg-muted rounded w-3/4" />
                  <div className="h-3 sm:h-4 bg-muted rounded w-1/2 mt-2" />
                </CardHeader>
                <CardContent>
                  <div className="h-16 sm:h-20 bg-muted rounded" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : scripts.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <EmptyState
              icon={FileCode}
              title="Нет скриптов"
              description="Добавьте первый скрипт для удобного использования на серверах"
            />
          </div>
        ) : (
          <div className="grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {scripts.map((script) => (
              <ScriptCard
                key={script.id}
                script={script}
                onEdit={handleEditScript}
                onDelete={handleDeleteScript}
              />
            ))}
          </div>
        )}
      </div>

      <ScriptDialog
        open={isDialogOpen}
        onOpenChange={(open) => {
          setIsDialogOpen(open);
          if (!open) {
            setSelectedScript(null);
          }
        }}
        script={selectedScript}
      />

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить скрипт?</AlertDialogTitle>
            <AlertDialogDescription>
              Это действие нельзя отменить. Скрипт будет удалён безвозвратно.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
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
