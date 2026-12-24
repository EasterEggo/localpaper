import type {
  AnnotationStroke,
  BookMetadata,
  ReaderSettings,
  ReflowableBookContent,
} from '@localpaper/shared';

export async function fetchBooks(): Promise<BookMetadata[]> {
  const res = await fetch('/api/books');
  if (!res.ok) throw new Error('Failed to load library');
  return res.json();
}

export async function uploadBook(file: File): Promise<BookMetadata> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch('/api/books', { method: 'POST', body: form });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || 'Failed to upload book');
  }
  return res.json();
}

export async function deleteBook(id: string): Promise<void> {
  const res = await fetch(`/api/books/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete book');
}

export async function fetchReflowableContent(id: string): Promise<ReflowableBookContent> {
  const res = await fetch(`/api/books/${id}/content`);
  if (!res.ok) throw new Error('Failed to load book content');
  return res.json();
}

export async function fetchCbzManifest(
  id: string
): Promise<Array<{ page: number; file: string; mimeType: string }>> {
  const res = await fetch(`/api/books/${id}/content`);
  if (!res.ok) throw new Error('Failed to load comic pages');
  return res.json();
}

export async function saveBookProgress(id: string, currentPage: number): Promise<BookMetadata> {
  const res = await fetch(`/api/books/${id}/progress`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPage }),
  });
  if (!res.ok) throw new Error('Failed to save progress');
  return res.json();
}

export async function fetchBookAnnotations(
  bookId: string
): Promise<Record<string, AnnotationStroke[]>> {
  const res = await fetch(`/api/books/${bookId}/annotations`);
  if (!res.ok) throw new Error('Failed to load annotations');
  const data = (await res.json()) as { pages: Record<string, AnnotationStroke[]> };
  return data.pages ?? {};
}

export async function savePageAnnotations(
  bookId: string,
  page: number,
  strokes: AnnotationStroke[]
): Promise<void> {
  const res = await fetch(`/api/books/${bookId}/annotations/${page}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ strokes }),
  });
  if (!res.ok) throw new Error('Failed to save annotations');
}

export async function fetchSettings(): Promise<ReaderSettings> {
  const res = await fetch('/api/settings');
  if (!res.ok) throw new Error('Failed to load settings');
  return res.json();
}

export async function saveSettings(settings: ReaderSettings): Promise<ReaderSettings> {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
  if (!res.ok) throw new Error('Failed to save settings');
  return res.json();
}
