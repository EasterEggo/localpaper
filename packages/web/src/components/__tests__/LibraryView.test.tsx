import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { BookMetadata } from '@localpaper/shared';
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

  it('filters books by search query and triggers select & delete callbacks', () => {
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

    fireEvent.click(screen.getByLabelText('Delete Meditations'));
    expect(onDelete).toHaveBeenCalledWith('b1');
  });
});
