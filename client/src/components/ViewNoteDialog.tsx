import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StickyNote, Calendar } from "lucide-react";
import { sanitizeText } from "@/lib/sanitize";
import type { Note } from "@shared/schema";
import { format } from "date-fns";
import { ru } from "date-fns/locale";

interface ViewNoteDialogProps {
  note: Note | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function ViewNoteDialog({ note, open, onOpenChange }: ViewNoteDialogProps) {
  if (!note) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[80vh]" data-testid="dialog-view-note">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <StickyNote className="h-5 w-5" />
            Заметка
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 overflow-y-auto max-h-[60vh]">
          <div>
            <h3 className="text-lg font-semibold mb-3">{sanitizeText(note.title)}</h3>
            <div className="prose prose-sm dark:prose-invert max-w-none">
              <p className="text-sm whitespace-pre-wrap">{sanitizeText(note.content)}</p>
            </div>
          </div>

          <div className="space-y-2 pt-4 border-t">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Calendar className="h-4 w-4" />
              <span>
                Создано: {format(new Date(note.createdAt), "d MMMM yyyy, HH:mm", { locale: ru })}
              </span>
            </div>

            {note.updatedAt && new Date(note.updatedAt).getTime() !== new Date(note.createdAt).getTime() && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Calendar className="h-4 w-4" />
                <span>
                  Обновлено: {format(new Date(note.updatedAt), "d MMMM yyyy, HH:mm", { locale: ru })}
                </span>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
