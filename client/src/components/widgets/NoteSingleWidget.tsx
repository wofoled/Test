import { useState, memo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { StickyNote, Edit2, Check, X } from "lucide-react";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { sanitizeText, sanitizeHtml } from "@/lib/sanitize";
import type { Note } from "@shared/schema";

interface NoteSingleWidgetProps {
  noteId: string;
}

const NoteSingleWidget = memo(function NoteSingleWidget({ noteId }: NoteSingleWidgetProps) {
  const { toast } = useToast();
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");

  const { data: notes = [] } = useQuery<Note[]>({
    queryKey: ["/api/notes"],
  });

  const note = notes.find(n => n.id === noteId);

  const updateNoteMutation = useMutation({
    mutationFn: async (data: { title: string; content: string }) => {
      return apiRequest("PATCH", `/api/notes/${noteId}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
      setIsEditing(false);
      toast({ title: "Заметка обновлена" });
    },
    onError: () => {
      toast({ title: "Ошибка", variant: "destructive" });
    },
  });

  const handleEdit = () => {
    if (note) {
      setEditTitle(note.title);
      setEditContent(note.content);
      setIsEditing(true);
    }
  };

  const handleSave = () => {
    if (editTitle.trim() && editContent.trim()) {
      updateNoteMutation.mutate({ title: editTitle, content: editContent });
    }
  };

  const handleCancel = () => {
    setIsEditing(false);
    setEditTitle("");
    setEditContent("");
  };

  if (!note) {
    return (
      <Card className="h-full flex flex-col" data-testid="widget-note-single-empty">
        <CardContent className="flex items-center justify-center flex-1">
          <p className="text-sm text-muted-foreground">Заметка не найдена</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="h-full flex flex-col" data-testid={`widget-note-single-${noteId}`}>
      <CardHeader className="p-3 pb-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          {isEditing ? (
            <Input
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="text-sm font-semibold h-8"
              data-testid="input-edit-title"
            />
          ) : (
            <CardTitle className="text-xs sm:text-sm flex items-center gap-1.5 min-w-0 flex-1">
              <StickyNote className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{sanitizeText(note.title)}</span>
            </CardTitle>
          )}
          <div className="flex items-center gap-0.5 shrink-0">
            {isEditing ? (
              <>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  onClick={handleSave}
                  disabled={updateNoteMutation.isPending}
                  data-testid="button-save-note"
                >
                  <Check className="h-3.5 w-3.5 text-green-500" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  onClick={handleCancel}
                  disabled={updateNoteMutation.isPending}
                  data-testid="button-cancel-edit"
                >
                  <X className="h-3.5 w-3.5 text-destructive" />
                </Button>
              </>
            ) : (
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                onClick={handleEdit}
                data-testid="button-edit-note"
              >
                <Edit2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex-1 min-h-0 overflow-hidden p-3 pt-0">
        {isEditing ? (
          <Textarea
            value={editContent}
            onChange={(e) => setEditContent(e.target.value)}
            className="h-full resize-none text-sm"
            data-testid="textarea-edit-content"
          />
        ) : (
          <div 
            className="text-xs whitespace-pre-wrap overflow-auto h-full" 
            data-testid="text-note-content"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(note.content) }}
          />
        )}
      </CardContent>
    </Card>
  );
});

export default NoteSingleWidget;
