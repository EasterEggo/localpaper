import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';

describe('LocalPaper REST API', () => {
  let tmpDir: string;
  let app: ReturnType<typeof createApp>['app'];
  let close: () => void;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localpaper-test-'));
    const created = createApp({ dataDir: tmpDir, dbPath: ':memory:' });
    app = created.app;
    close = created.close;
  });

  afterEach(() => {
    close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns health status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('uploads a book, lists it, fetches its content, updates progress, and deletes it', async () => {
    const upload = await request(app)
      .post('/api/books')
      .attach('file', Buffer.from('# Test Book\n\nOnce upon a time in a 3D library.'), 'test-book.md');

    expect(upload.status).toBe(201);
    expect(upload.body.title).toBe('Test Book');
    expect(upload.body.format).toBe('md');
    const bookId = upload.body.id as string;

    const list = await request(app).get('/api/books');
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].id).toBe(bookId);

    const content = await request(app).get(`/api/books/${bookId}/content`);
    expect(content.status).toBe(200);
    expect(content.body.chapters.length).toBeGreaterThanOrEqual(1);

    const progress = await request(app)
      .patch(`/api/books/${bookId}/progress`)
      .send({ currentPage: 4 });
    expect(progress.status).toBe(200);
    expect(progress.body.currentPage).toBe(4);

    const del = await request(app).delete(`/api/books/${bookId}`);
    expect(del.status).toBe(204);

    const listAfter = await request(app).get('/api/books');
    expect(listAfter.body).toHaveLength(0);
  });

  it('persists and retrieves pencil & marker annotations per page', async () => {
    const upload = await request(app)
      .post('/api/books')
      .attach('file', Buffer.from('Hello annotated world.'), 'annot.txt');
    const bookId = upload.body.id as string;

    const strokes = [
      {
        id: 'st-1',
        tool: 'pencil',
        color: '#2b2b2b',
        width: 2.5,
        opacity: 0.85,
        points: [
          { x: 0.1, y: 0.2 },
          { x: 0.3, y: 0.25 },
        ],
      },
      {
        id: 'st-2',
        tool: 'marker',
        color: '#f7df4c',
        width: 16,
        opacity: 0.4,
        points: [
          { x: 0.2, y: 0.5 },
          { x: 0.7, y: 0.5 },
        ],
      },
    ];

    const putRes = await request(app)
      .put(`/api/books/${bookId}/annotations/3`)
      .send({ strokes });
    expect(putRes.status).toBe(200);
    expect(putRes.body.strokes).toHaveLength(2);

    const getRes = await request(app).get(`/api/books/${bookId}/annotations?page=3`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.strokes).toHaveLength(2);
    expect(getRes.body.strokes[1].tool).toBe('marker');

    const getAll = await request(app).get(`/api/books/${bookId}/annotations`);
    expect(getAll.status).toBe(200);
    expect(getAll.body.pages['3']).toHaveLength(2);
  });

  it('persists and retrieves global reader settings (paper color, light, age, wear, weight)', async () => {
    const initial = await request(app).get('/api/settings');
    expect(initial.status).toBe(200);
    expect(initial.body.paperWeight).toBe(90);

    const updated = await request(app)
      .put('/api/settings')
      .send({
        ...initial.body,
        paperColor: 'parchment',
        lightPreset: 'candlelight',
        paperAge: 65,
        paperWear: 45,
        paperWeight: 135,
      });
    expect(updated.status).toBe(200);
    expect(updated.body.paperColor).toBe('parchment');
    expect(updated.body.lightPreset).toBe('candlelight');
    expect(updated.body.paperWeight).toBe(135);

    const fetched = await request(app).get('/api/settings');
    expect(fetched.body.paperAge).toBe(65);
    expect(fetched.body.paperWear).toBe(45);
  });
});
