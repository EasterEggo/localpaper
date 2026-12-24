import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DEFAULT_READER_SETTINGS, type BookMetadata, type ReflowableBookContent } from '@localpaper/shared';

vi.mock('../../engine/pdfRenderer.js', () => ({
  PdfPageProvider: vi.fn().mockImplementation(() => ({
    load: vi.fn().mockResolvedValue(1),
    getOutline: vi.fn().mockResolvedValue([]),
    renderPage: vi.fn().mockResolvedValue(null),
    getCachedTextLines: vi.fn().mockReturnValue([]),
    destroy: vi.fn(),
  })),
}));

vi.mock('../../three/BookScene.js', () => ({
  BookScene: vi.fn().mockImplementation(() => ({
    setBookMeta: vi.fn(),
    applySettings: vi.fn(),
    setAnnotationMode: vi.fn(),
    setMagnifierMode: vi.fn(),
    markTexturesDirty: vi.fn(),
    markSideTextureDirty: vi.fn(),
    flushSideTextureNow: vi.fn(),
    triggerAnimatedTurn: vi.fn(),
    destroy: vi.fn(),
  })),
}));

const {
  fetchBookAnnotationsMock,
  fetchReflowableContentMock,
  saveBookProgressMock,
  savePageAnnotationsMock,
} = vi.hoisted(() => ({
  fetchBookAnnotationsMock: vi.fn(),
  fetchReflowableContentMock: vi.fn(),
  saveBookProgressMock: vi.fn(),
  savePageAnnotationsMock: vi.fn(),
}));

vi.mock('../../api.js', () => ({
  fetchBookAnnotations: fetchBookAnnotationsMock,
  fetchCbzManifest: vi.fn().mockResolvedValue([]),
  fetchReflowableContent: fetchReflowableContentMock,
  saveBookProgress: saveBookProgressMock,
  savePageAnnotations: savePageAnnotationsMock,
}));

import { ReaderView } from '../ReaderView.js';

const SAMPLE_BOOK: BookMetadata = {
  id: 'book-1',
  title: 'Meditations',
  author: 'Marcus Aurelius',
  format: 'epub',
  layoutType: 'reflowable',
  pageCount: 12,
  coverColor: '#4a2c2a',
  hasCoverImage: false,
  currentPage: 9,
  fileSize: 42000,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const LONG_PARA =
  'Waste no more time arguing about what a good person should be. Be one, and cultivate quiet discipline across every season of life.';

const SAMPLE_CONTENT: ReflowableBookContent = {
  bookId: 'book-1',
  chapters: [
    {
      id: 'ch-1',
      title: 'Book One',
      tocLevel: 0,
      blocks: [
        { type: 'heading', level: 1, text: 'Book One' },
        ...Array.from({ length: 14 }, () => ({ type: 'paragraph' as const, text: LONG_PARA })),
      ],
    },
    {
      id: 'ch-2',
      title: 'Book Two',
      tocLevel: 0,
      blocks: [
        { type: 'heading', level: 1, text: 'Book Two' },
        ...Array.from({ length: 10 }, () => ({ type: 'paragraph' as const, text: LONG_PARA })),
      ],
    },
  ],
};

describe('ReaderView', () => {
  let getContextSpy: { mockRestore: () => void };

  beforeAll(() => {
    getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);
  });

  afterAll(() => {
    getContextSpy.mockRestore();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    fetchBookAnnotationsMock.mockResolvedValue({});
    fetchReflowableContentMock.mockResolvedValue(SAMPLE_CONTENT);
    saveBookProgressMock.mockResolvedValue(undefined);
    savePageAnnotationsMock.mockResolvedValue(undefined);
  });

  it('renders a space before the · author separator in the title pill (BUG-9)', async () => {
    const { container } = render(
      <ReaderView
        book={SAMPLE_BOOK}
        settings={DEFAULT_READER_SETTINGS}
        onSettingsChange={vi.fn()}
        onBack={vi.fn()}
      />
    );

    await waitFor(() => expect(fetchReflowableContentMock).toHaveBeenCalled());
    const pill = container.querySelector('.lp-book-title-pill');
    expect(pill?.textContent).toBe('Meditations · Marcus Aurelius');
  });

  it('clamps leftPage <= totalPages when fontSize shrinks and reduces paginated length (BUG-2)', async () => {
    const { container, rerender } = render(
      <ReaderView
        book={{ ...SAMPLE_BOOK, currentPage: 9, pageCount: 12 }}
        settings={{ ...DEFAULT_READER_SETTINGS, fontSize: 26 }}
        onSettingsChange={vi.fn()}
        onBack={vi.fn()}
      />
    );

    await waitFor(() => expect(fetchReflowableContentMock).toHaveBeenCalled());

    rerender(
      <ReaderView
        book={{ ...SAMPLE_BOOK, currentPage: 9, pageCount: 12 }}
        settings={{ ...DEFAULT_READER_SETTINGS, fontSize: 12 }}
        onSettingsChange={vi.fn()}
        onBack={vi.fn()}
      />
    );

    await waitFor(() => {
      const readout = container.querySelector('.lp-page-readout')?.textContent ?? '';
      const match = /^(\d+)–(\d+)\s*\/\s*(\d+)$/.exec(readout.trim());
      expect(match).not.toBeNull();
      const left = Number(match![1]);
      const right = Number(match![2]);
      const total = Number(match![3]);
      expect(left).toBeLessThanOrEqual(total);
      expect(right).toBeLessThanOrEqual(total);
      expect(left % 2).toBe(1);
    });
  });

  it('persists progress via saveBookProgress when scrubbing .lp-scrubber (BUG-4)', async () => {
    render(
      <ReaderView
        book={{ ...SAMPLE_BOOK, currentPage: 1 }}
        settings={{ ...DEFAULT_READER_SETTINGS, fontSize: 24 }}
        onSettingsChange={vi.fn()}
        onBack={vi.fn()}
      />
    );

    await waitFor(() => expect(fetchReflowableContentMock).toHaveBeenCalled());

    const scrubber = screen.getByLabelText('Page scrubber') as HTMLInputElement;
    fireEvent.change(scrubber, { target: { value: '3' } });

    await waitFor(
      () => {
        expect(saveBookProgressMock).toHaveBeenCalledWith('book-1', 3);
      },
      { timeout: 1500 }
    );
  });

  it('handles Escape priority chain: closes SettingsDrawer & TocPopover before calling onBack (FEAT-2)', async () => {
    const onBack = vi.fn();
    render(
      <ReaderView
        book={SAMPLE_BOOK}
        settings={DEFAULT_READER_SETTINGS}
        onSettingsChange={vi.fn()}
        onBack={onBack}
      />
    );

    await waitFor(() => expect(fetchReflowableContentMock).toHaveBeenCalled());

    // Open TOC and Settings
    fireEvent.click(screen.getByTitle('Table of Contents'));
    expect(screen.getByRole('dialog', { name: 'Chapters' })).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Paper & Lighting Settings'));
    expect(screen.getByText('Paper & Atmosphere')).toBeInTheDocument();

    // 1st Escape closes SettingsDrawer
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('Paper & Atmosphere')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Chapters' })).toBeInTheDocument();
    expect(onBack).not.toHaveBeenCalled();

    // 2nd Escape closes TocPopover
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Chapters' })).not.toBeInTheDocument();
    expect(onBack).not.toHaveBeenCalled();

    // 3rd Escape exits back to Library
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
  });

  it('requires inline confirmation before clearing spread annotations (FEAT-5)', async () => {
    fetchBookAnnotationsMock.mockResolvedValue({
      1: [
        {
          id: 'stroke-1',
          tool: 'pencil',
          color: '#2b2a29',
          width: 2.5,
          opacity: 0.85,
          points: [
            { x: 0.2, y: 0.2 },
            { x: 0.4, y: 0.2 },
          ],
        },
      ],
    });

    render(
      <ReaderView
        book={{ ...SAMPLE_BOOK, currentPage: 1 }}
        settings={DEFAULT_READER_SETTINGS}
        onSettingsChange={vi.fn()}
        onBack={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Clear annotations')).not.toBeDisabled();
    });

    // Click Trash -> opens inline confirmation, does NOT clear yet
    fireEvent.click(screen.getByLabelText('Clear annotations'));
    expect(screen.getByRole('alertdialog', { name: 'Confirm clear annotations' })).toBeInTheDocument();
    expect(savePageAnnotationsMock).not.toHaveBeenCalled();

    // Cancel -> dismisses confirmation without clearing
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(
      screen.queryByRole('alertdialog', { name: 'Confirm clear annotations' })
    ).not.toBeInTheDocument();
    expect(savePageAnnotationsMock).not.toHaveBeenCalled();

    // Click Trash then Clear -> persists empty strokes for spread pages
    fireEvent.click(screen.getByLabelText('Clear annotations'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(savePageAnnotationsMock).toHaveBeenCalledWith('book-1', 1, []);
    expect(savePageAnnotationsMock).toHaveBeenCalledWith('book-1', 2, []);
  });

  it('allows deleting the open book from ReaderView after inline confirmation', async () => {
    const onDeleteBook = vi.fn();
    render(
      <ReaderView
        book={SAMPLE_BOOK}
        settings={DEFAULT_READER_SETTINGS}
        onSettingsChange={vi.fn()}
        onBack={vi.fn()}
        onDeleteBook={onDeleteBook}
      />
    );

    const deleteBtn = await screen.findByLabelText('Delete book');
    fireEvent.click(deleteBtn);
    expect(screen.getByRole('alertdialog', { name: 'Confirm delete book' })).toBeInTheDocument();
    expect(onDeleteBook).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText('Confirm delete Meditations'));
    expect(onDeleteBook).toHaveBeenCalledWith('book-1');
  });
});
