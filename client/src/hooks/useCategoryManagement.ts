import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface CategoryData {
  id: string;
  name: string;
  color: string;
  password?: string | null;
  order: number;
}

interface UseCategoryManagementProps {
  apiPath: string;
  itemsQueryKey?: string;
  enabled?: boolean;
  successMessages?: {
    create?: string;
    update?: string;
    delete?: string;
  };
}

export function useCategoryManagement<T extends CategoryData>({
  apiPath,
  itemsQueryKey,
  enabled = true,
  successMessages = {},
}: UseCategoryManagementProps) {
  const { toast } = useToast();
  
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<string | null>(null);
  const [editingCategory, setEditingCategory] = useState<{
    id: string | null;
    name: string;
    color: string;
    password?: string;
  }>({
    id: null,
    name: "",
    color: "#3b82f6",
    password: "",
  });

  const { data: categories = [], isLoading } = useQuery<T[]>({
    queryKey: [apiPath],
    enabled,
  });

  const createMutation = useMutation({
    mutationFn: async (categoryData: { name: string; color: string; password?: string }) => {
      return apiRequest("POST", apiPath, categoryData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [apiPath] });
      setEditingCategory({ id: null, name: "", color: "#3b82f6", password: "" });
      setIsDialogOpen(false);
      toast({
        title: "Категория создана",
        description: successMessages.create || "Новая категория успешно добавлена",
      });
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось создать категорию",
        variant: "destructive",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: { name: string; color: string; password?: string } }) => {
      return apiRequest("PATCH", `${apiPath}/${id}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [apiPath] });
      setEditingCategory({ id: null, name: "", color: "#3b82f6", password: "" });
      setIsDialogOpen(false);
      toast({
        title: "Категория обновлена",
        description: successMessages.update || "Изменения успешно сохранены",
      });
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось обновить категорию",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest("DELETE", `${apiPath}/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [apiPath] });
      if (itemsQueryKey) {
        queryClient.invalidateQueries({ queryKey: [itemsQueryKey] });
      }
      setSelectedCategoryId(null);
      setDeleteDialogOpen(false);
      setCategoryToDelete(null);
      toast({
        title: "Категория удалена",
        description: successMessages.delete || "Категория успешно удалена",
      });
    },
    onError: () => {
      toast({
        title: "Ошибка",
        description: "Не удалось удалить категорию",
        variant: "destructive",
      });
    },
  });

  const handleSave = () => {
    if (!editingCategory.name.trim()) return;
    
    const passwordToSend = editingCategory.password && editingCategory.password.trim() ? editingCategory.password : undefined;
    
    if (editingCategory.id) {
      updateMutation.mutate({
        id: editingCategory.id,
        data: { 
          name: editingCategory.name, 
          color: editingCategory.color,
          ...(passwordToSend !== undefined && { password: passwordToSend }),
        },
      });
    } else {
      createMutation.mutate({
        name: editingCategory.name,
        color: editingCategory.color,
        ...(passwordToSend !== undefined && { password: passwordToSend }),
      });
    }
  };

  const handleEdit = (category: T) => {
    setEditingCategory({ 
      id: category.id, 
      name: category.name, 
      color: category.color,
      password: category.password || "",
    });
    setIsDialogOpen(true);
  };

  const handleDeleteClick = (categoryId: string) => {
    setCategoryToDelete(categoryId);
    setDeleteDialogOpen(true);
  };

  const confirmDelete = () => {
    if (categoryToDelete) {
      deleteMutation.mutate(categoryToDelete);
    }
  };

  const openCreateDialog = () => {
    setEditingCategory({ id: null, name: "", color: "#3b82f6", password: "" });
    setIsDialogOpen(true);
  };

  return {
    categories,
    isLoading,
    selectedCategoryId,
    setSelectedCategoryId,
    isDialogOpen,
    setIsDialogOpen,
    deleteDialogOpen,
    setDeleteDialogOpen,
    editingCategory,
    setEditingCategory,
    categoryToDelete,
    handleSave,
    handleEdit,
    handleDeleteClick,
    confirmDelete,
    openCreateDialog,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending,
    isDeleting: deleteMutation.isPending,
  };
}
