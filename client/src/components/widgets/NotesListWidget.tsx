import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { StickyNote, FileText } from "lucide-react";
import { sanitizeText } from "@/lib/sanitize";
import { memo, useState } from "react";
import type { Note } from "@shared/schema";
import ViewNoteDialog from "@/components/ViewNoteDialog";

interface NotesListWidgetProps {
  limit?: number;
}

const NotesListWidget = memo(function NotesListWidget({ limit = 5 }: NotesListWidgetProps) {
  const [selectedNote, setSelectedNote] = useState<Note | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const { data: notes = [] } = useQuery<Note[]>({
    queryKey: ["/api/notes"],
  });

  const displayNotes = notes.slice(0, limit);

  const handleNoteClick = (note: Note) => {
    setSelectedNote(note);
    setDialogOpen(true);
  };

  return (
    <Card className="h-full flex flex-col" data-testid="widget-notes-list">
      <CardHeader className="pb-2 md:pb-3 shrink-0">
        <CardTitle className="text-sm sm:text-base md:text-lg flex items-center gap-2">
          <StickyNote className="h-4 w-4 md:h-5 md:w-5 shrink-0" />
          <span className="truncate">Заметки</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex-1 min-h-0 overflow-hidden p-3 md:p-4 pt-0">
        {displayNotes.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center" data-testid="empty-state-notes">
            <div className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-muted flex items-center justify-center mb-2">
              <FileText className="w-5 h-5 md:w-6 md:h-6 text-muted-foreground" />
            </div>
            <p className="text-sm md:text-base font-medium mb-1">Нет заметок</p>
            <p className="text-xs md:text-sm text-muted-foreground">
              Перейдите в раздел Заметки
            </p>
          </div>
        ) : (
          <ScrollArea className="h-full">
            <div className="space-y-2 md:space-y-3 pr-2">
              {displayNotes.map((note) => (
                <div
                  key={note.id}
                  className="p-2 md:p-3 lg:p-4 rounded-md hover-elevate active-elevate-2 cursor-pointer border"
                  onClick={() => handleNoteClick(note)}
                  data-testid={`note-item-${note.id}`}
                >
                  <h4 className="font-medium text-sm md:text-base truncate">{sanitizeText(note.title)}</h4>
                  <p className="text-xs md:text-sm text-muted-foreground truncate mt-1 md:mt-1.5">
                    {sanitizeText(note.content)}
                  </p>
                </div>
              ))}
            </div>
          </ScrollArea>
        )}
      </CardContent>

      <ViewNoteDialog 
        note={selectedNote} 
        open={dialogOpen} 
        onOpenChange={setDialogOpen}
      />
    </Card>
  );
});

export default NotesListWidget;
