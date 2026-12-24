import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { BookMetadata } from '@localpaper/shared';

const { panByMock, setBooksMock, destroyMock } = vi.hoisted(() => ({
  panByMock: vi.fn(),
  setBooksMock: vi.fn(),
  destroyMock: vi.fn(),
}));

vi.mock('../../three/BookshelfScene.js', () => ({
  BookshelfScene: vi.fn().mockImplementation(() => ({
    setBooks: setBooksMock,
    panBy: panByMock,
    destroy: destroyMock,
  })),
}));

import { LibraryView } from '../LibraryView.js';

const SAMPLE_BOOKS: BookMetadata[] = [
  {
    id: 'b1',
    title: 'Meditations',
    author: 'Marcus Aurelius',
    format: 'epub',
    layoutType: 'reflowable',
    pageCount: 180,
    coverColor: '#4a2c2a',
    hasCoverImage: false,
    currentPage: 12,
    fileSize: 54000,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'b2',
    title: 'Field Guide to Paper',
    author: 'Elena Vance',
    format: 'pdf',
    layoutType: 'fixed',
    pageCount: 95,
    coverColor: '#263d35',
    hasCoverImage: false,
    currentPage: 1,
    fileSize: 120000,
    createdAt: '2026-01-02T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
  },
];

describe('LibraryView', () => {
  beforeEach(() => {
    panByMock.mockClear();
    setBooksMock.mockClear();
    destroyMock.mockClear();
  });

  it('renders empty state when no books exist', () => {
    render(
      <LibraryView
        books={[]}
        uploading={false}
        error={null}
        onUploadFiles={vi.fn()}
        onSelectBook={vi.fn()}
        onDeleteBook={vi.fn()}
        disable3D
      />
    );
    expect(screen.getByText(/Your wooden shelf is empty/i)).toBeInTheDocument();
  });

  it('filters books, requires 2-step delete confirmation, and supports Cancel delete', () => {
    const onSelect = vi.fn();
    const onDelete = vi.fn();
    render(
      <LibraryView
        books={SAMPLE_BOOKS}
        uploading={false}
        error={null}
        onUploadFiles={vi.fn()}
        onSelectBook={onSelect}
        onDeleteBook={onDelete}
        disable3D
      />
    );

    const search = screen.getByPlaceholderText(/Search titles/i);
    fireEvent.change(search, { target: { value: 'Meditations' } });

    expect(screen.getAllByText('Meditations').length).toBeGreaterThan(0);
    expect(screen.queryByText('Field Guide to Paper')).not.toBeInTheDocument();

    // Step 1: click Delete -> should NOT delete yet
    fireEvent.click(screen.getByLabelText('Delete Meditations'));
    expect(onDelete).not.toHaveBeenCalled();

    // Cancel delete -> restores button and does NOT delete
    fireEvent.click(screen.getByLabelText('Cancel delete'));
    expect(onDelete).not.toHaveBeenCalled();

    // Step 2: click Delete then Confirm
    fireEvent.click(screen.getByLabelText('Delete Meditations'));
    fireEvent.click(screen.getByLabelText('Confirm delete Meditations'));
    expect(onDelete).toHaveBeenCalledWith('b1');
  });

  it('shows zero-match search empty state and Clear search restores full list', () => {
    render(
      <LibraryView
        books={SAMPLE_BOOKS}
        uploading={false}
        error={null}
        onUploadFiles={vi.fn()}
        onSelectBook={vi.fn()}
        onDeleteBook={vi.fn()}
        disable3D
      />
    );

    const search = screen.getByPlaceholderText(/Search titles/i);
    fireEvent.change(search, { target: { value: 'Nonexistent Book' } });

    expect(screen.getByText(/No books match/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));

    expect(screen.getAllByText('Meditations').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Field Guide to Paper').length).toBeGreaterThan(0);
  });

  it('renders dismissible error banner invoking onDismissError', () => {
    const onDismissError = vi.fn();
    render(
      <LibraryView
        books={SAMPLE_BOOKS}
        uploading={false}
        error="Upload failed"
        onUploadFiles={vi.fn()}
        onSelectBook={vi.fn()}
        onDeleteBook={vi.fn()}
        onDismissError={onDismissError}
        disable3D
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Upload failed');
    fireEvent.click(screen.getByLabelText('Dismiss error'));
    expect(onDismissError).toHaveBeenCalledTimes(1);
  });

  it('renders 3D shelf pan buttons and book count indicator without WebGL crash', () => {
    render(
      <LibraryView
        books={SAMPLE_BOOKS}
        uploading={false}
        error={null}
        onUploadFiles={vi.fn()}
        onSelectBook={vi.fn()}
        onDeleteBook={vi.fn()}
      />
    );

    expect(screen.getByText('2 books')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Pan shelf left'));
    expect(panByMock).toHaveBeenCalledWith(1.8);
    fireEvent.click(screen.getByLabelText('Pan shelf right'));
    expect(panByMock).toHaveBeenCalledWith(-1.8);
  });
});
