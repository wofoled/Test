import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { ServerGroup } from "@shared/schema";

interface ServerWithMetrics {
  id: string;
  name: string;
  [key: string]: unknown;
}

interface ApplyTriggersDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function ApplyTriggersDialog({ isOpen, onClose }: ApplyTriggersDialogProps) {
  const { toast } = useToast();
  const [sourceServerId, setSourceServerId] = useState("");
  const [targetGroupId, setTargetGroupId] = useState("");

  const { data: servers = [] } = useQuery<ServerWithMetrics[]>({
    queryKey: ["/api/servers"],
  });

  const { data: groups = [] } = useQuery<ServerGroup[]>({
    queryKey: ["/api/server-groups"],
  });

  const applyTriggersMutation = useMutation({
    mutationFn: async ({ sourceServerId, targetGroupId }: { sourceServerId: string; targetGroupId: string }) => {
      return apiRequest("POST", `/api/server-groups/${targetGroupId}/apply-triggers`, { sourceServerId });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/triggers"] });
      toast({ title: "Триггеры применены", description: "Триггеры успешно скопированы ко всем серверам в группе" });
      onClose();
      setSourceServerId("");
      setTargetGroupId("");
    },
  });

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="w-[95vw] max-w-[95vw] sm:max-w-lg" data-testid="dialog-apply-triggers">
        <DialogHeader>
          <DialogTitle>Применить триггеры к группе</DialogTitle>
          <DialogDescription>
            Скопируйте триггеры от одного сервера ко всем серверам в группе
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="source-server">Сервер-источник триггеров</Label>
            <Select value={sourceServerId} onValueChange={setSourceServerId}>
              <SelectTrigger data-testid="select-source-server">
                <SelectValue placeholder="Выберите сервер" />
              </SelectTrigger>
              <SelectContent>
                {servers.map((server) => (
                  <SelectItem key={server.id} value={server.id}>
                    {server.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="target-group">Целевая группа</Label>
            <Select value={targetGroupId} onValueChange={setTargetGroupId}>
              <SelectTrigger data-testid="select-target-group">
                <SelectValue placeholder="Выберите группу" />
              </SelectTrigger>
              <SelectContent>
                {groups.map((group) => (
                  <SelectItem key={group.id} value={group.id}>
                    {group.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            onClick={() => applyTriggersMutation.mutate({ sourceServerId, targetGroupId })}
            disabled={!sourceServerId || !targetGroupId || applyTriggersMutation.isPending}
            className="w-full"
            data-testid="button-apply-triggers"
          >
            {applyTriggersMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Применение...
              </>
            ) : (
              'Применить триггеры'
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
