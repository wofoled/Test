import { useState, useRef, useMemo, useCallback, memo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Plus, Trash2, Edit, Search, Loader2, Bell, Flag, Filter, Calendar, Clock, FileText } from "lucide-react";
import { EmptyState } from "./EmptyState";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { SkeletonCard } from "@/components/ui/skeleton";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { sanitizeText } from "@/lib/sanitize";
import { useVirtualizedList } from "@/hooks/useVirtualizedList";
import { useDebounce } from "@/hooks/useDebounce";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { PullToRefreshIndicator } from "@/components/PullToRefreshIndicator";
import ViewNoteDialog from "@/components/ViewNoteDialog";
import type { Note, Reminder } from "@shared/schema";

interface NotesModuleProps {
  selectedCategoryId: string | null;
}

interface NoteCardProps {
  note: Note;
  draggedNote: string | null;
  onDragStart: (noteId: string) => void;
  onDragEnd: () => void;
  onEdit: (note: Note) => void;
  onDelete: (noteId: string) => void;
  onOpenReminder: (note: Note) => void;
  onView: (note: Note) => void;
  setPriority: (data: { id: string; level: number }) => void;
  getNoteReminders: (noteId: string) => Reminder[];
}

const NoteCard = memo(function NoteCard({
  note,
  draggedNote,
  onDragStart,
  onDragEnd,
  onEdit,
  onDelete,
  onOpenReminder,
  onView,
  setPriority,
  getNoteReminders
}: NoteCardProps) {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' && !e.defaultPrevented) {
      onEdit(note);
    } else if (e.key === 'Delete' && !e.defaultPrevented) {
      onDelete(note.id);
    }
  };

  return (
    <Card
      draggable
      onDragStart={() => onDragStart(note.id)}
      onDragEnd={onDragEnd}
      onClick={() => onView(note)}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      role="button"
      aria-label={`Заметка: ${note.title}`}
      className={`hover-elevate cursor-pointer min-h-[160px] ${
        draggedNote === note.id ? 'opacity-50' : ''
      } ${
        note.priorityLevel === 3 ? 'border-red-500' : 
        note.priorityLevel === 2 ? 'border-orange-500' : 
        note.priorityLevel === 1 ? 'border-blue-500' : ''
      }`}
      data-testid={`card-note-${note.id}`}
    >
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 pb-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <CardTitle className="text-lg truncate">{sanitizeText(note.title)}</CardTitle>
            {note.priorityLevel > 0 && (
              <Flag className={`w-4 h-4 flex-shrink-0 ${
                note.priorityLevel === 3 ? 'text-red-500' : 
                note.priorityLevel === 2 ? 'text-orange-500' : 
                'text-blue-500'
              }`} data-testid={`icon-priority-${note.id}`} />
            )}
          </div>
          <CardDescription className="text-xs mt-1 flex items-center gap-2">
            <span>
              {new Date(note.updatedAt).toLocaleDateString("ru-RU", { 
                day: '2-digit', 
                month: '2-digit', 
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
              })}
            </span>
            {note.reminderDate && (
              <span className="flex items-center gap-1 text-primary" data-testid={`reminder-indicator-${note.id}`}>
                <Bell className="w-3 h-3" />
                {new Date(note.reminderDate).toLocaleDateString("ru-RU", { 
                  day: '2-digit', 
                  month: '2-digit'
                })}
              </span>
            )}
          </CardDescription>
        </div>
        <div className="flex gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={(e) => e.stopPropagation()}
                data-testid={`button-priority-${note.id}`}
                aria-label="Установить приоритет заметки"
                className={note.priorityLevel > 0 ? (
                  note.priorityLevel === 3 ? 'text-red-500' : 
                  note.priorityLevel === 2 ? 'text-orange-500' : 
                  'text-blue-500'
                ) : ''}
              >
                <Flag className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
              <DropdownMenuItem 
                onClick={(e) => { e.stopPropagation(); setPriority({ id: note.id, level: 0 }); }}
                data-testid={`menu-priority-0-${note.id}`}
              >
                Не закреплено
              </DropdownMenuItem>
              <DropdownMenuItem 
                onClick={(e) => { e.stopPropagation(); setPriority({ id: note.id, level: 1 }); }}
                data-testid={`menu-priority-1-${note.id}`}
                className="text-blue-500"
              >
                <Flag className="w-4 h-4 mr-2" />
                Простое
              </DropdownMenuItem>
              <DropdownMenuItem 
                onClick={(e) => { e.stopPropagation(); setPriority({ id: note.id, level: 2 }); }}
                data-testid={`menu-priority-2-${note.id}`}
                className="text-orange-500"
              >
                <Flag className="w-4 h-4 mr-2" />
                Важно
              </DropdownMenuItem>
              <DropdownMenuItem 
                onClick={(e) => { e.stopPropagation(); setPriority({ id: note.id, level: 3 }); }}
                data-testid={`menu-priority-3-${note.id}`}
                className="text-red-500"
              >
                <Flag className="w-4 h-4 mr-2" />
                Очень важно
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => { e.stopPropagation(); onOpenReminder(note); }}
            data-testid={`button-create-reminder-${note.id}`}
            aria-label="Создать напоминание"
            title="Создать напоминание"
          >
            <Bell className="w-4 h-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => { e.stopPropagation(); onEdit(note); }}
            data-testid={`button-edit-note-${note.id}`}
            aria-label="Редактировать заметку"
          >
            <Edit className="w-4 h-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => { e.stopPropagation(); onDelete(note.id); }}
            data-testid={`button-delete-note-${note.id}`}
            aria-label="Удалить заметку"
          >
            <Trash2 className="w-4 h-4 text-destructive" />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground line-clamp-3">
          {sanitizeText(note.content || "Нет содержания")}
        </p>
        {getNoteReminders(note.id).length > 0 && (
          <div className="mt-3 pt-3 border-t flex flex-wrap gap-2">
            {getNoteReminders(note.id).map((reminder) => (
              <Badge 
                key={reminder.id} 
                variant="secondary" 
                className="text-xs"
                data-testid={`reminder-badge-${reminder.id}`}
              >
                <Clock className="w-3 h-3 mr-1" />
                {new Date(reminder.triggerDate).toLocaleDateString("ru-RU", { 
                  day: '2-digit', 
                  month: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit'
                })}
              </Badge>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
});

export default function NotesModule({ selectedCategoryId }: NotesModuleProps) {
  const { toast } = useToast();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearchQuery = useDebounce(searchQuery, 300);
  const [selectedNote, setSelectedNote] = useState<Note | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [noteToDelete, setNoteToDelete] = useState<string | null>(null);
  const [editingNote, setEditingNote] = useState<{ title: string; content: string; reminderDate?: Date | null }>({
    title: "",
    content: "",
    reminderDate: null,
  });
  const [createReminder, setCreateReminder] = useState(false);
  const [reminderRepeat, setReminderRepeat] = useState<"none" | "daily" | "weekly" | "monthly">("none");
  const [reminderTelegram, setReminderTelegram] = useState(false);
  const [draggedNote, setDraggedNote] = useState<string | null>(null);
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [dateFilter, setDateFilter] = useState<string>("all");
  
  const [reminderDialogOpen, setReminderDialogOpen] = useState(false);
  const [noteForReminder, setNoteForReminder] = useState<Note | null>(null);
  const [newReminder, setNewReminder] = useState({
    title: "",
    description: "",
    triggerDate: "",
    repeat: "none" as "none" | "daily" | "weekly" | "monthly",
    telegramEnabled: false,
  });

  const [viewDialogOpen, setViewDialogOpen] = useState(false);
  const [noteToView, setNoteToView] = useState<Note | null>(null);

  const { data: notes = [], isLoading, error } = useQuery<Note[]>({
    queryKey: ["/api/notes"],
  });

  const { data: allReminders = [] } = useQuery<Reminder[]>({
    queryKey: ["/api/reminders"],
  });

  const handleRefresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
    await queryClient.invalidateQueries({ queryKey: ["/api/reminders"] });
  }, []);

  const { scrollContainerRef, pullDistance, isRefreshing, isPulling, refreshStatus } = usePullToRefresh({
    onRefresh: handleRefresh,
    enabled: true,
    threshold: 80,
  });

  const createNoteMutation = useMutation({
    mutationFn: async (noteData: { title: string; content: string; reminderDate?: Date | null; categoryId?: string | null }) => {
      return apiRequest("POST", "/api/notes", noteData);
    },
    onMutate: async (newNote) => {
      await queryClient.cancelQueries({ queryKey: ["/api/notes"] });
      const previousNotes = queryClient.getQueryData<Note[]>(["/api/notes"]);
      
      const optimisticNote: Note = {
        id: `temp-${Date.now()}`,
        title: newNote.title,
        content: newNote.content,
        reminderDate: newNote.reminderDate || null,
        categoryId: newNote.categoryId || null,
        priorityLevel: 0,
        order: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      
      queryClient.setQueryData<Note[]>(["/api/notes"], (old) => 
        old ? [...old, optimisticNote] : [optimisticNote]
      );
      
      return { previousNotes };
    },
    onError: (err, newNote, context) => {
      if (context?.previousNotes) {
        queryClient.setQueryData(["/api/notes"], context.previousNotes);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось создать заметку",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      setEditingNote({ title: "", content: "", reminderDate: null });
      setIsDialogOpen(false);
      toast({
        title: "Заметка создана",
        description: "Ваша заметка успешно сохранена",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
    },
  });

  const updateNoteMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: { title: string; content: string; reminderDate?: Date | null } }) => {
      return apiRequest("PATCH", `/api/notes/${id}`, data);
    },
    onMutate: async ({ id, data }) => {
      await queryClient.cancelQueries({ queryKey: ["/api/notes"] });
      const previousNotes = queryClient.getQueryData<Note[]>(["/api/notes"]);
      
      queryClient.setQueryData<Note[]>(["/api/notes"], (old) =>
        old ? old.map((note) =>
          note.id === id
            ? { ...note, ...data, reminderDate: data.reminderDate || null, updatedAt: new Date() }
            : note
        ) : []
      );
      
      return { previousNotes };
    },
    onError: (err, variables, context) => {
      if (context?.previousNotes) {
        queryClient.setQueryData(["/api/notes"], context.previousNotes);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось обновить заметку",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      setEditingNote({ title: "", content: "", reminderDate: null });
      setSelectedNote(null);
      setIsDialogOpen(false);
      toast({
        title: "Заметка обновлена",
        description: "Изменения успешно сохранены",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest("DELETE", `/api/notes/${id}`);
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["/api/notes"] });
      const previousNotes = queryClient.getQueryData<Note[]>(["/api/notes"]);
      
      queryClient.setQueryData<Note[]>(["/api/notes"], (old) =>
        old ? old.filter((note) => note.id !== id) : []
      );
      
      return { previousNotes };
    },
    onError: (err, id, context) => {
      if (context?.previousNotes) {
        queryClient.setQueryData(["/api/notes"], context.previousNotes);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось удалить заметку",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      setSelectedNote(null);
      toast({
        title: "Заметка удалена",
        description: "Заметка успешно удалена",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
    },
  });

  const setPriorityMutation = useMutation({
    mutationFn: async ({ id, level }: { id: string; level: number }) => {
      return apiRequest("POST", `/api/notes/${id}/priority`, { level });
    },
    onMutate: async ({ id, level }) => {
      await queryClient.cancelQueries({ queryKey: ["/api/notes"] });
      const previousNotes = queryClient.getQueryData<Note[]>(["/api/notes"]);
      
      queryClient.setQueryData<Note[]>(["/api/notes"], (old) =>
        old ? old.map((note) =>
          note.id === id ? { ...note, priorityLevel: level } : note
        ) : []
      );
      
      return { previousNotes };
    },
    onError: (err, variables, context) => {
      if (context?.previousNotes) {
        queryClient.setQueryData(["/api/notes"], context.previousNotes);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось установить уровень важности",
        variant: "destructive",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
    },
  });

  const moveNoteMutation = useMutation({
    mutationFn: async ({ noteId, categoryId, order }: { noteId: string; categoryId: string | null; order: number }) => {
      return apiRequest("POST", `/api/notes/${noteId}/move`, { categoryId, order });
    },
    onMutate: async ({ noteId, categoryId, order }) => {
      await queryClient.cancelQueries({ queryKey: ["/api/notes"] });
      const previousNotes = queryClient.getQueryData<Note[]>(["/api/notes"]);
      
      queryClient.setQueryData<Note[]>(["/api/notes"], (old) =>
        old ? old.map((note) =>
          note.id === noteId ? { ...note, categoryId, order } : note
        ) : []
      );
      
      return { previousNotes };
    },
    onError: (err, variables, context) => {
      if (context?.previousNotes) {
        queryClient.setQueryData(["/api/notes"], context.previousNotes);
      }
      toast({
        title: "Ошибка",
        description: "Не удалось переместить заметку",
        variant: "destructive",
      });
    },
    onSuccess: () => {
      toast({
        title: "Заметка перемещена",
        description: "Заметка успешно перемещена в другую категорию",
      });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
    },
  });

  const filteredNotes = useMemo(() => {
    return notes
      .filter(note => {
        if (selectedCategoryId !== null) {
          return note.categoryId === selectedCategoryId;
        }
        return note.categoryId === null || note.categoryId === undefined;
      })
      .filter(
        (note) =>
          note.title.toLowerCase().includes(debouncedSearchQuery.toLowerCase()) ||
          note.content.toLowerCase().includes(debouncedSearchQuery.toLowerCase())
      )
      .filter((note) => {
        if (priorityFilter === "all") return true;
        if (priorityFilter === "no-priority") return note.priorityLevel === 0;
        return note.priorityLevel === parseInt(priorityFilter);
      })
      .filter((note) => {
        if (dateFilter === "all") return true;
        const noteDate = new Date(note.updatedAt);
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        
        switch (dateFilter) {
          case "today":
            return noteDate >= today;
          case "yesterday":
            const yesterday = new Date(today);
            yesterday.setDate(yesterday.getDate() - 1);
            return noteDate >= yesterday && noteDate < today;
          case "week":
            const weekAgo = new Date(today);
            weekAgo.setDate(weekAgo.getDate() - 7);
            return noteDate >= weekAgo;
          case "month":
            const monthAgo = new Date(today);
            monthAgo.setMonth(monthAgo.getMonth() - 1);
            return noteDate >= monthAgo;
          case "older":
            const olderThan = new Date(today);
            olderThan.setMonth(olderThan.getMonth() - 1);
            return noteDate < olderThan;
          default:
            return true;
        }
      });
  }, [notes, selectedCategoryId, debouncedSearchQuery, priorityFilter, dateFilter]);

  const { virtualItems, totalSize } = useVirtualizedList({
    items: filteredNotes,
    itemHeight: 220,
    containerRef: scrollContainerRef,
    overscan: 8,
  });

  const createReminderMutation = useMutation({
    mutationFn: async (reminderData: { 
      title: string; 
      description: string; 
      triggerDate: string; 
      repeat: string;
      telegramEnabled: boolean;
      linkedNoteId?: string | null;
    }) => {
      return apiRequest("POST", "/api/reminders", reminderData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reminders"] });
      toast({
        title: "Напоминание создано",
        description: "Напоминание успешно создано",
      });
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось создать напоминание",
        variant: "destructive",
      });
    },
  });

  const handleAddNote = async () => {
    if (!editingNote.title.trim()) return;
    const noteData: any = {
      title: editingNote.title,
      content: editingNote.content,
      categoryId: selectedCategoryId,
    };
    
    try {
      const createdNote = await apiRequest("POST", "/api/notes", noteData) as any;
      
      if (createReminder && editingNote.reminderDate) {
        await createReminderMutation.mutateAsync({
          title: editingNote.title,
          description: editingNote.content.slice(0, 200),
          triggerDate: editingNote.reminderDate.toISOString(),
          repeat: reminderRepeat,
          telegramEnabled: reminderTelegram,
          linkedNoteId: createdNote.id,
        });
      }
      
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
      setEditingNote({ title: "", content: "", reminderDate: null });
      setCreateReminder(false);
      setReminderRepeat("none");
      setReminderTelegram(false);
      setIsDialogOpen(false);
      
      toast({
        title: "Заметка создана",
        description: createReminder ? "Заметка и напоминание успешно созданы" : "Ваша заметка успешно сохранена",
      });
    } catch (error) {
      toast({
        title: "Ошибка",
        description: "Не удалось создать заметку",
        variant: "destructive",
      });
    }
  };

  const handleDeleteNote = useCallback((id: string) => {
    setNoteToDelete(id);
    setDeleteDialogOpen(true);
  }, []);

  const confirmDelete = () => {
    if (noteToDelete) {
      deleteNoteMutation.mutate(noteToDelete);
      setDeleteDialogOpen(false);
      setNoteToDelete(null);
    }
  };

  const handleEditNote = useCallback((note: Note) => {
    setEditingNote({ 
      title: note.title, 
      content: note.content,
      reminderDate: note.reminderDate ? new Date(note.reminderDate) : null
    });
    setSelectedNote(note);
    setIsDialogOpen(true);
  }, []);

  const handleViewNote = useCallback((note: Note) => {
    setNoteToView(note);
    setViewDialogOpen(true);
  }, []);

  const handleUpdateNote = () => {
    if (!selectedNote || !editingNote.title.trim()) return;
    const noteData: any = {
      title: editingNote.title,
      content: editingNote.content,
    };
    if (editingNote.reminderDate) {
      noteData.reminderDate = editingNote.reminderDate.toISOString();
    }
    updateNoteMutation.mutate({ id: selectedNote.id, data: noteData });
  };

  const handleDragStart = useCallback((noteId: string) => {
    setDraggedNote(noteId);
  }, []);

  const handleDragEnd = useCallback(() => {
    setDraggedNote(null);
  }, []);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (!draggedNote) return;

    const note = notes.find(n => n.id === draggedNote);
    if (!note) return;

    if (note.categoryId !== selectedCategoryId) {
      const categoryNotes = notes.filter(n => 
        selectedCategoryId !== null 
          ? n.categoryId === selectedCategoryId 
          : (n.categoryId === null || n.categoryId === undefined)
      );
      const maxOrder = categoryNotes.length > 0 
        ? Math.max(...categoryNotes.map(n => n.order || 0))
        : -1;
      
      moveNoteMutation.mutate({
        noteId: draggedNote,
        categoryId: selectedCategoryId,
        order: maxOrder + 1,
      });
    }
    
    setDraggedNote(null);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleOpenReminderDialog = useCallback((note: Note) => {
    setNoteForReminder(note);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);
    
    setNewReminder({
      title: `Напоминание: ${note.title}`,
      description: note.content.slice(0, 200),
      triggerDate: tomorrow.toISOString().slice(0, 16),
      repeat: "none",
      telegramEnabled: false,
    });
    setReminderDialogOpen(true);
  }, []);

  const handleCreateReminder = async () => {
    if (!newReminder.title.trim() || !newReminder.triggerDate || !noteForReminder) return;
    
    try {
      const isoDate = new Date(newReminder.triggerDate).toISOString();
      
      await createReminderMutation.mutateAsync({
        title: newReminder.title,
        description: newReminder.description,
        triggerDate: isoDate,
        repeat: newReminder.repeat,
        telegramEnabled: newReminder.telegramEnabled,
        linkedNoteId: noteForReminder.id,
      });
      
      setReminderDialogOpen(false);
      setNoteForReminder(null);
      setNewReminder({
        title: "",
        description: "",
        triggerDate: "",
        repeat: "none",
        telegramEnabled: false,
      });
    } catch (error) {
      console.error("Failed to create reminder:", error);
    }
  };

  const getNoteReminders = useCallback((noteId: string) => {
    return allReminders.filter(r => r.linkedNoteId === noteId && r.enabled);
  }, [allReminders]);

  const handleSetPriority = useCallback((data: { id: string; level: number }) => {
    setPriorityMutation.mutate(data);
  }, [setPriorityMutation]);

  return (
    <div 
      className="flex flex-col h-full overflow-hidden"
      onDrop={handleDrop}
      onDragOver={handleDragOver}
    >
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-3 sm:mb-4 md:mb-6 gap-2 sm:gap-3 md:gap-4 px-2 sm:px-3 md:px-4 pt-2 sm:pt-3 md:pt-4 shrink-0 flex-wrap">
        <div className="flex-1 w-full sm:w-auto sm:max-w-md">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Поиск заметок..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
              data-testid="input-search-notes"
            />
          </div>
        </div>
        
        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
          <Select value={priorityFilter} onValueChange={setPriorityFilter}>
            <SelectTrigger className="w-[140px] sm:w-[160px] md:w-[180px] text-sm" data-testid="select-priority-filter">
              <Filter className="w-4 h-4 mr-2" />
              <SelectValue placeholder="Приоритет" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все приоритеты</SelectItem>
              <SelectItem value="no-priority">Без приоритета</SelectItem>
              <SelectItem value="1">
                <span className="flex items-center gap-2 text-blue-500">
                  <Flag className="w-4 h-4" />
                  Простое
                </span>
              </SelectItem>
              <SelectItem value="2">
                <span className="flex items-center gap-2 text-orange-500">
                  <Flag className="w-4 h-4" />
                  Важно
                </span>
              </SelectItem>
              <SelectItem value="3">
                <span className="flex items-center gap-2 text-red-500">
                  <Flag className="w-4 h-4" />
                  Очень важно
                </span>
              </SelectItem>
            </SelectContent>
          </Select>
          
          <Select value={dateFilter} onValueChange={setDateFilter}>
            <SelectTrigger className="w-[140px] sm:w-[160px] md:w-[180px] text-sm" data-testid="select-date-filter">
              <Calendar className="w-4 h-4 mr-2" />
              <SelectValue placeholder="Дата" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все даты</SelectItem>
              <SelectItem value="today">Сегодня</SelectItem>
              <SelectItem value="yesterday">Вчера</SelectItem>
              <SelectItem value="week">За неделю</SelectItem>
              <SelectItem value="month">За месяц</SelectItem>
              <SelectItem value="older">Старше месяца</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button
              onClick={() => {
                setSelectedNote(null);
                setEditingNote({ title: "", content: "", reminderDate: null });
                setCreateReminder(false);
                setReminderRepeat("none");
                setReminderTelegram(false);
              }}
              data-testid="button-add-note"
              className="w-full sm:w-auto"
            >
              <Plus className="w-4 h-4 mr-2" />
              <span className="hidden sm:inline">Новая заметка</span>
              <span className="sm:hidden">Новая</span>
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {selectedNote ? "Редактировать заметку" : "Новая заметка"}
              </DialogTitle>
              <DialogDescription>
                {selectedNote
                  ? "Внесите изменения в заметку"
                  : "Создайте новую заметку"}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={(e) => { e.preventDefault(); selectedNote ? handleUpdateNote() : handleAddNote(); }} className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label htmlFor="note-title">Заголовок</Label>
                <Input
                  id="note-title"
                  placeholder="Заголовок заметки"
                  value={editingNote.title}
                  onChange={(e) =>
                    setEditingNote({ ...editingNote, title: e.target.value })
                  }
                  data-testid="input-note-title"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="note-content">Содержание</Label>
                <Textarea
                  id="note-content"
                  placeholder="Текст заметки..."
                  value={editingNote.content}
                  onChange={(e) =>
                    setEditingNote({ ...editingNote, content: e.target.value })
                  }
                  rows={8}
                  data-testid="input-note-content"
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border p-4">
                <div className="space-y-0.5">
                  <Label className="text-base">Создать напоминание</Label>
                  <p className="text-sm text-muted-foreground">
                    Получать уведомление о заметке
                  </p>
                </div>
                <Switch
                  checked={createReminder}
                  onCheckedChange={setCreateReminder}
                  data-testid="switch-create-reminder"
                />
              </div>
              
              {createReminder && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="note-reminder">Дата и время напоминания</Label>
                    <Input
                      id="note-reminder"
                      type="datetime-local"
                      value={editingNote.reminderDate ? 
                        new Date(editingNote.reminderDate.getTime() - editingNote.reminderDate.getTimezoneOffset() * 60000)
                          .toISOString().slice(0, 16) : ''}
                      onChange={(e) => {
                        const value = e.target.value;
                        setEditingNote({ 
                          ...editingNote, 
                          reminderDate: value ? new Date(value) : null 
                        });
                      }}
                      data-testid="input-note-reminder-date"
                    />
                  </div>
                  
                  <div className="space-y-2">
                    <Label htmlFor="note-reminder-repeat">Повтор</Label>
                    <Select value={reminderRepeat} onValueChange={(value: "none" | "daily" | "weekly" | "monthly") => setReminderRepeat(value)}>
                      <SelectTrigger id="note-reminder-repeat" data-testid="select-note-reminder-repeat">
                        <SelectValue placeholder="Выберите повтор" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Без повтора</SelectItem>
                        <SelectItem value="daily">Ежедневно</SelectItem>
                        <SelectItem value="weekly">Еженедельно</SelectItem>
                        <SelectItem value="monthly">Ежемесячно</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  
                  <div className="flex items-center justify-between rounded-lg border p-4">
                    <div className="space-y-0.5">
                      <Label className="text-base">Уведомления в Telegram</Label>
                      <p className="text-sm text-muted-foreground">
                        Получать напоминания в Telegram
                      </p>
                    </div>
                    <Switch
                      checked={reminderTelegram}
                      onCheckedChange={setReminderTelegram}
                      data-testid="switch-note-reminder-telegram"
                    />
                  </div>
                </>
              )}
              <Button
                type="submit"
                className="w-full"
                data-testid="button-save-note"
                disabled={createNoteMutation.isPending || updateNoteMutation.isPending}
              >
                {createNoteMutation.isPending || updateNoteMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Сохранение...
                  </>
                ) : (
                  selectedNote ? "Сохранить" : "Создать"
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
            <CardDescription>Не удалось загрузить заметки</CardDescription>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <ScrollArea className="flex-1">
          <div className="space-y-3 sm:space-y-4 p-2 sm:p-3 md:p-4">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        </ScrollArea>
      ) : filteredNotes.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={searchQuery ? "Ничего не найдено" : "Создайте первую заметку"}
          description={
            searchQuery
              ? "По вашему запросу ничего не найдено. Попробуйте изменить параметры поиска или фильтры."
              : "Заметки помогут организовать ваши мысли, задачи и важную информацию в одном месте"
          }
          actionLabel={!searchQuery ? "Создать заметку" : undefined}
          onAction={!searchQuery ? () => {
            setSelectedNote(null);
            setEditingNote({ title: "", content: "", reminderDate: null });
            setCreateReminder(false);
            setReminderRepeat("none");
            setReminderTelegram(false);
            setIsDialogOpen(true);
          } : undefined}
          hint={!searchQuery ? "Используйте приоритеты и напоминания для важных задач" : undefined}
        />
      ) : (
        <ScrollArea className="flex-1" ref={scrollContainerRef}>
          <div className="relative">
            <PullToRefreshIndicator pullDistance={pullDistance} refreshStatus={refreshStatus} />
            <div style={{ height: `${totalSize}px`, position: 'relative' }}>
              {virtualItems.map((virtualItem) => {
                const note = filteredNotes[virtualItem.index];
                return (
                  <div
                    key={note.id}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${virtualItem.size}px`,
                      transform: `translateY(${virtualItem.start}px)`,
                    }}
                  >
                    <NoteCard
                      note={note}
                      draggedNote={draggedNote}
                      onDragStart={handleDragStart}
                      onDragEnd={handleDragEnd}
                      onEdit={handleEditNote}
                      onDelete={handleDeleteNote}
                      onOpenReminder={handleOpenReminderDialog}
                      onView={handleViewNote}
                      setPriority={handleSetPriority}
                      getNoteReminders={getNoteReminders}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </ScrollArea>
      )}

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent data-testid="dialog-confirm-delete">
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить заметку?</AlertDialogTitle>
            <AlertDialogDescription>
              Это действие нельзя отменить. Заметка будет удалена безвозвратно.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete">Отмена</AlertDialogCancel>
            <AlertDialogAction 
              onClick={confirmDelete}
              data-testid="button-confirm-delete"
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={reminderDialogOpen} onOpenChange={setReminderDialogOpen}>
        <DialogContent data-testid="dialog-create-reminder-from-note">
          <DialogHeader>
            <DialogTitle>Создать напоминание для заметки</DialogTitle>
            <DialogDescription>
              Создайте напоминание связанное с заметкой "{noteForReminder?.title}"
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); handleCreateReminder(); }} className="space-y-4 mt-4">
            <div className="space-y-2">
              <Label htmlFor="reminder-title">Название напоминания</Label>
              <Input
                id="reminder-title"
                placeholder="Название"
                value={newReminder.title}
                onChange={(e) => setNewReminder({ ...newReminder, title: e.target.value })}
                data-testid="input-reminder-title"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reminder-description">Описание</Label>
              <Textarea
                id="reminder-description"
                placeholder="Описание..."
                value={newReminder.description}
                onChange={(e) => setNewReminder({ ...newReminder, description: e.target.value })}
                rows={3}
                data-testid="input-reminder-description"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reminder-date">Дата и время</Label>
              <Input
                id="reminder-date"
                type="datetime-local"
                value={newReminder.triggerDate}
                onChange={(e) => setNewReminder({ ...newReminder, triggerDate: e.target.value })}
                data-testid="input-reminder-date"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reminder-repeat">Повтор</Label>
              <Select 
                value={newReminder.repeat} 
                onValueChange={(value: "none" | "daily" | "weekly" | "monthly") => 
                  setNewReminder({ ...newReminder, repeat: value })
                }
              >
                <SelectTrigger id="reminder-repeat" data-testid="select-reminder-repeat">
                  <SelectValue placeholder="Выберите повтор" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Без повтора</SelectItem>
                  <SelectItem value="daily">Ежедневно</SelectItem>
                  <SelectItem value="weekly">Еженедельно</SelectItem>
                  <SelectItem value="monthly">Ежемесячно</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between rounded-lg border p-4">
              <div className="space-y-0.5">
                <Label className="text-base">Уведомления в Telegram</Label>
                <p className="text-sm text-muted-foreground">
                  Получать напоминания в Telegram
                </p>
              </div>
              <Switch
                checked={newReminder.telegramEnabled}
                onCheckedChange={(checked) => 
                  setNewReminder({ ...newReminder, telegramEnabled: checked })
                }
                data-testid="switch-reminder-telegram"
              />
            </div>
            <Button
              type="submit"
              className="w-full"
              data-testid="button-save-reminder"
              disabled={createReminderMutation.isPending}
            >
              {createReminderMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Создание...
                </>
              ) : (
                "Создать напоминание"
              )}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <ViewNoteDialog 
        note={noteToView} 
        open={viewDialogOpen} 
        onOpenChange={setViewDialogOpen}
      />
    </div>
  );
}
