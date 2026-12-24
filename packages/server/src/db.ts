import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_READER_SETTINGS,
  ReaderSettingsSchema,
  type AnnotationStroke,
  type BookMetadata,
  type ReaderSettings,
} from '@localpaper/shared';

interface BookRow {
  id: string;
  title: string;
  author: string;
  format: string;
  layout_type: string;
  page_count: number;
  cover_color: string;
  has_cover_image: number;
  current_page: number;
  file_size: number;
  created_at: string;
  updated_at: string;
}

export interface LibraryStore {
  listBooks(): BookMetadata[];
  getBook(id: string): BookMetadata | null;
  insertBook(book: BookMetadata): void;
  updateBookProgress(id: string, currentPage: number): BookMetadata | null;
  deleteBook(id: string): boolean;
  getPageAnnotations(bookId: string, page: number): AnnotationStroke[];
  getAllBookAnnotations(bookId: string): Record<string, AnnotationStroke[]>;
  savePageAnnotations(bookId: string, page: number, strokes: AnnotationStroke[]): void;
  getSettings(): ReaderSettings;
  saveSettings(settings: ReaderSettings): ReaderSettings;
  close(): void;
}

function rowToBook(row: BookRow): BookMetadata {
  return {
    id: row.id,
    title: row.title,
    author: row.author,
    format: row.format as BookMetadata['format'],
    layoutType: row.layout_type as BookMetadata['layoutType'],
    pageCount: row.page_count,
    coverColor: row.cover_color,
    hasCoverImage: Boolean(row.has_cover_image),
    currentPage: row.current_page,
    fileSize: row.file_size,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createDatabase(dbPath: string): LibraryStore {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      format TEXT NOT NULL,
      layout_type TEXT NOT NULL,
      page_count INTEGER NOT NULL DEFAULT 1,
      cover_color TEXT NOT NULL,
      has_cover_image INTEGER NOT NULL DEFAULT 0,
      current_page INTEGER NOT NULL DEFAULT 1,
      file_size INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS annotations (
      book_id TEXT NOT NULL,
      page INTEGER NOT NULL,
      strokes_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (book_id, page),
      FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  return {
    listBooks() {
      const rows = db
        .prepare('SELECT * FROM books ORDER BY updated_at DESC')
        .all() as unknown as BookRow[];
      return rows.map(rowToBook);
    },

    getBook(id) {
      const row = db
        .prepare('SELECT * FROM books WHERE id = ?')
        .get(id) as unknown as BookRow | undefined;
      return row ? rowToBook(row) : null;
    },

    insertBook(book) {
      db.prepare(
        `INSERT INTO books (
          id, title, author, format, layout_type, page_count,
          cover_color, has_cover_image, current_page, file_size, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        book.id,
        book.title,
        book.author,
        book.format,
        book.layoutType,
        book.pageCount,
        book.coverColor,
        book.hasCoverImage ? 1 : 0,
        book.currentPage,
        book.fileSize,
        book.createdAt,
        book.updatedAt
      );
    },

    updateBookProgress(id, currentPage) {
      const now = new Date().toISOString();
      const res = db
        .prepare('UPDATE books SET current_page = ?, updated_at = ? WHERE id = ?')
        .run(Math.max(1, Math.floor(currentPage)), now, id);
      if (res.changes === 0) return null;
      return this.getBook(id);
    },

    deleteBook(id) {
      const res = db.prepare('DELETE FROM books WHERE id = ?').run(id);
      return Number(res.changes) > 0;
    },

    getPageAnnotations(bookId, page) {
      const row = db
        .prepare('SELECT strokes_json FROM annotations WHERE book_id = ? AND page = ?')
        .get(bookId, page) as unknown as { strokes_json: string } | undefined;
      if (!row) return [];
      return JSON.parse(row.strokes_json) as AnnotationStroke[];
    },

    getAllBookAnnotations(bookId) {
      const rows = db
        .prepare('SELECT page, strokes_json FROM annotations WHERE book_id = ?')
        .all(bookId) as unknown as Array<{ page: number; strokes_json: string }>;
      const result: Record<string, AnnotationStroke[]> = {};
      for (const row of rows) {
        result[String(row.page)] = JSON.parse(row.strokes_json) as AnnotationStroke[];
      }
      return result;
    },

    savePageAnnotations(bookId, page, strokes) {
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO annotations (book_id, page, strokes_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(book_id, page) DO UPDATE SET
           strokes_json = excluded.strokes_json,
           updated_at = excluded.updated_at`
      ).run(bookId, page, JSON.stringify(strokes), now);
    },

    getSettings() {
      const row = db
        .prepare('SELECT value_json FROM settings WHERE key = ?')
        .get('reader') as unknown as { value_json: string } | undefined;
      if (!row) return { ...DEFAULT_READER_SETTINGS };
      try {
        return ReaderSettingsSchema.parse(JSON.parse(row.value_json));
      } catch {
        return { ...DEFAULT_READER_SETTINGS };
      }
    },

    saveSettings(settings) {
      const validated = ReaderSettingsSchema.parse(settings);
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`
      ).run('reader', JSON.stringify(validated), now);
      return validated;
    },

    close() {
      db.close();
    },
  };
}
