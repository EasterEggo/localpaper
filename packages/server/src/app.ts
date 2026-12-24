import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import {
  PageAnnotationsPayloadSchema,
  ReaderSettingsSchema,
  type BookMetadata,
} from '@localpaper/shared';
import { createDatabase, type LibraryStore } from './db.js';
import { parseBookBuffer, UnsupportedFormatError } from './parsers/index.js';

const COVER_PALETTE = [
  '#4a2c2a', // burgundy leather
  '#263d35', // forest linen
  '#25334a', // navy cloth
  '#523d28', // walnut brown
  '#3e2f47', // plum binding
  '#2c4242', // deep teal
  '#5c3a21', // chestnut
  '#36383b', // charcoal
];

function pickCoverColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return COVER_PALETTE[hash % COVER_PALETTE.length];
}

export interface CreateAppOptions {
  dataDir: string;
  dbPath?: string;
  webDistDir?: string;
}

export function createApp(options: CreateAppOptions): {
  app: express.Express;
  store: LibraryStore;
  close: () => void;
} {
  const { dataDir, webDistDir } = options;
  const booksDir = path.join(dataDir, 'books');
  fs.mkdirSync(booksDir, { recursive: true });

  const dbPath = options.dbPath ?? path.join(dataDir, 'localpaper.sqlite');
  const store = createDatabase(dbPath);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '25mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 250 * 1024 * 1024 },
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'localpaper' });
  });

  // List all books
  app.get('/api/books', (_req, res) => {
    res.json(store.listBooks());
  });

  // Upload & ingest a book in any supported format
  app.post('/api/books', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No file uploaded' });
        return;
      }

      const originalName = req.file.originalname || 'book.txt';
      const parsed = await parseBookBuffer(req.file.buffer, originalName);
      const id = crypto.randomUUID();
      const bookDir = path.join(booksDir, id);
      fs.mkdirSync(bookDir, { recursive: true });

      // Store raw original file for PDF or archival
      if (parsed.format === 'pdf') {
        fs.writeFileSync(path.join(bookDir, 'source.pdf'), req.file.buffer);
      } else if (parsed.format === 'cbz' && parsed.cbzPages) {
        const pagesDir = path.join(bookDir, 'pages');
        fs.mkdirSync(pagesDir, { recursive: true });
        const manifest = parsed.cbzPages.map((p, idx) => {
          const ext = path.extname(p.name) || '.jpg';
          const outName = `${String(idx + 1).padStart(4, '0')}${ext}`;
          fs.writeFileSync(path.join(pagesDir, outName), p.data);
          return { page: idx + 1, file: outName, mimeType: p.mimeType };
        });
        fs.writeFileSync(path.join(bookDir, 'cbz-manifest.json'), JSON.stringify(manifest));
      } else {
        fs.writeFileSync(
          path.join(bookDir, 'content.json'),
          JSON.stringify({ bookId: id, chapters: parsed.chapters })
        );
      }

      let hasCoverImage = false;
      if (parsed.coverImage) {
        fs.writeFileSync(path.join(bookDir, 'cover.bin'), parsed.coverImage.data);
        fs.writeFileSync(
          path.join(bookDir, 'cover.meta.json'),
          JSON.stringify({ mimeType: parsed.coverImage.mimeType })
        );
        hasCoverImage = true;
      }

      const now = new Date().toISOString();
      const metadata: BookMetadata = {
        id,
        title: parsed.title,
        author: parsed.author,
        format: parsed.format,
        layoutType: parsed.layoutType,
        pageCount: parsed.pageCount,
        coverColor: pickCoverColor(parsed.title + id),
        hasCoverImage,
        currentPage: 1,
        fileSize: req.file.size,
        createdAt: now,
        updatedAt: now,
      };

      store.insertBook(metadata);
      res.status(201).json(metadata);
    } catch (err) {
      if (err instanceof UnsupportedFormatError) {
        res.status(422).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: (err as Error).message || 'Failed to ingest book' });
    }
  });

  app.get('/api/books/:id', (req, res) => {
    const book = store.getBook(req.params.id);
    if (!book) {
      res.status(404).json({ error: 'Book not found' });
      return;
    }
    res.json(book);
  });

  app.get('/api/books/:id/content', (req, res) => {
    const book = store.getBook(req.params.id);
    if (!book) {
      res.status(404).json({ error: 'Book not found' });
      return;
    }
    const bookDir = path.join(booksDir, book.id);
    if (book.format === 'pdf') {
      const pdfPath = path.join(bookDir, 'source.pdf');
      if (!fs.existsSync(pdfPath)) {
        res.status(404).json({ error: 'PDF source missing' });
        return;
      }
      res.setHeader('Content-Type', 'application/pdf');
      fs.createReadStream(pdfPath).pipe(res);
      return;
    }
    if (book.format === 'cbz') {
      const manifestPath = path.join(bookDir, 'cbz-manifest.json');
      if (!fs.existsSync(manifestPath)) {
        res.status(404).json({ error: 'CBZ manifest missing' });
        return;
      }
      res.setHeader('Content-Type', 'application/json');
      res.send(fs.readFileSync(manifestPath, 'utf-8'));
      return;
    }
    const contentPath = path.join(bookDir, 'content.json');
    if (!fs.existsSync(contentPath)) {
      res.status(404).json({ error: 'Book content missing' });
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.send(fs.readFileSync(contentPath, 'utf-8'));
  });

  app.get('/api/books/:id/pages/:pageNum', (req, res) => {
    const book = store.getBook(req.params.id);
    if (!book || book.format !== 'cbz') {
      res.status(404).json({ error: 'Page not found' });
      return;
    }
    const pageNum = Number(req.params.pageNum);
    const bookDir = path.join(booksDir, book.id);
    const manifestPath = path.join(bookDir, 'cbz-manifest.json');
    if (!fs.existsSync(manifestPath)) {
      res.status(404).json({ error: 'Manifest not found' });
      return;
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as Array<{
      page: number;
      file: string;
      mimeType: string;
    }>;
    const item = manifest.find((m) => m.page === pageNum);
    if (!item) {
      res.status(404).json({ error: 'Page index out of range' });
      return;
    }
    res.setHeader('Content-Type', item.mimeType);
    fs.createReadStream(path.join(bookDir, 'pages', item.file)).pipe(res);
  });

  app.get('/api/books/:id/cover', (req, res) => {
    const book = store.getBook(req.params.id);
    if (!book || !book.hasCoverImage) {
      res.status(404).json({ error: 'Cover not found' });
      return;
    }
    const bookDir = path.join(booksDir, book.id);
    const coverPath = path.join(bookDir, 'cover.bin');
    const metaPath = path.join(bookDir, 'cover.meta.json');
    if (!fs.existsSync(coverPath)) {
      res.status(404).json({ error: 'Cover file missing' });
      return;
    }
    const mimeType = fs.existsSync(metaPath)
      ? (JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as { mimeType: string }).mimeType
      : 'image/jpeg';
    res.setHeader('Content-Type', mimeType);
    fs.createReadStream(coverPath).pipe(res);
  });

  app.patch('/api/books/:id/progress', (req, res) => {
    const currentPage = Number(req.body?.currentPage);
    if (!Number.isFinite(currentPage) || currentPage < 1) {
      res.status(400).json({ error: 'Invalid currentPage' });
      return;
    }
    const updated = store.updateBookProgress(req.params.id, currentPage);
    if (!updated) {
      res.status(404).json({ error: 'Book not found' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/books/:id', (req, res) => {
    const deleted = store.deleteBook(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Book not found' });
      return;
    }
    const bookDir = path.join(booksDir, req.params.id);
    fs.rmSync(bookDir, { recursive: true, force: true });
    res.status(204).end();
  });

  // Annotations
  app.get('/api/books/:id/annotations', (req, res) => {
    const book = store.getBook(req.params.id);
    if (!book) {
      res.status(404).json({ error: 'Book not found' });
      return;
    }
    if (req.query.page !== undefined) {
      const page = Number(req.query.page);
      if (!Number.isInteger(page) || page < 1) {
        res.status(400).json({ error: 'Invalid page number' });
        return;
      }
      res.json({ page, strokes: store.getPageAnnotations(book.id, page) });
      return;
    }
    res.json({ pages: store.getAllBookAnnotations(book.id) });
  });

  app.put('/api/books/:id/annotations/:page', (req, res) => {
    const book = store.getBook(req.params.id);
    if (!book) {
      res.status(404).json({ error: 'Book not found' });
      return;
    }
    const page = Number(req.params.page);
    if (!Number.isInteger(page) || page < 1) {
      res.status(400).json({ error: 'Invalid page number' });
      return;
    }
    const parsed = PageAnnotationsPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid annotations payload', details: parsed.error.issues });
      return;
    }
    store.savePageAnnotations(book.id, page, parsed.data.strokes);
    res.json({ page, strokes: parsed.data.strokes });
  });

  // Settings
  app.get('/api/settings', (_req, res) => {
    res.json(store.getSettings());
  });

  app.put('/api/settings', (req, res) => {
    const parsed = ReaderSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid settings', details: parsed.error.issues });
      return;
    }
    const saved = store.saveSettings(parsed.data);
    res.json(saved);
  });

  // Serve built web frontend in production
  if (webDistDir && fs.existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  }

  return { app, store, close: () => store.close() };
}
