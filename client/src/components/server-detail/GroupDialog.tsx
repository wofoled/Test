import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { insertServerGroupSchema } from "@shared/schema";
import type { ServerGroup } from "@shared/schema";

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

export default function GroupDialog({ group, isOpen, onClose }: GroupDialogProps) {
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
            <Button
              type="submit"
              className="w-full"
              disabled={createGroupMutation.isPending || updateGroupMutation.isPending}
              data-testid="button-save-group"
            >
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
