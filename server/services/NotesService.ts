import type { IStorage } from "../storage";
import type { Note, InsertNote, UpdateNote, Category, InsertCategory, UpdateCategory } from "@shared/schema";

export class NotesService {
  constructor(private storage: IStorage) {}

  async getNotes(categoryId?: string | null): Promise<Note[]> {
    return this.storage.getNotes(categoryId);
  }

  async getNote(id: string): Promise<Note | undefined> {
    return this.storage.getNote(id);
  }

  async createNote(insertNote: InsertNote): Promise<Note> {
    return this.storage.createNote(insertNote);
  }

  async updateNote(id: string, updateNote: UpdateNote): Promise<Note | undefined> {
    return this.storage.updateNote(id, updateNote);
  }

  async deleteNote(id: string): Promise<boolean> {
    return this.storage.deleteNote(id);
  }

  async getCategories(): Promise<Category[]> {
    return this.storage.getCategories();
  }

  async createCategory(insertCategory: InsertCategory): Promise<Category> {
    return this.storage.createCategory(insertCategory);
  }

  async updateCategory(id: string, updateCategory: UpdateCategory): Promise<Category | undefined> {
    return this.storage.updateCategory(id, updateCategory);
  }

  async deleteCategory(id: string): Promise<boolean> {
    return this.storage.deleteCategory(id);
  }
}
