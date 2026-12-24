import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  Search,
  Trash2,
  BookOpen,
  LayoutGrid,
  Box,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import type { BookMetadata } from '@localpaper/shared';
import { BookshelfScene } from '../three/BookshelfScene.js';

interface LibraryViewProps {
  books: BookMetadata[];
  uploading: boolean;
  error: string | null;
  onUploadFiles: (files: FileList | File[]) => void;
  onSelectBook: (book: BookMetadata) => void;
  onDeleteBook: (id: string) => void;
  onDismissError?: () => void;
  disable3D?: boolean;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  books,
  uploading,
  error,
  onUploadFiles,
  onSelectBook,
  onDeleteBook,
  onDismissError,
  disable3D = false,
}) => {
  const shelfRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<BookshelfScene | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'3d' | 'grid'>(disable3D ? 'grid' : '3d');
  const [hoveredBook, setHoveredBook] = useState<BookMetadata | null>(null);
  const [inspectedBook, setInspectedBook] = useState<BookMetadata | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const filtered = useMemo(
    () =>
      books.filter((b) => {
        const q = query.trim().toLowerCase();
        if (!q) return true;
        return (
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q) ||
          b.format.toLowerCase().includes(q)
        );
      }),
    [books, query]
  );

  const hasFilteredBooks = filtered.length > 0;

  useEffect(() => {
    setInspectedBook(null);
    setConfirmDeleteId(null);
  }, [viewMode, query]);

  useEffect(() => {
    setInspectedBook((prev) =>
      prev && books.some((b) => b.id === prev.id) ? prev : null
    );
    setConfirmDeleteId((prev) =>
      prev && books.some((b) => b.id === prev) ? prev : null
    );
  }, [books]);

  useEffect(() => {
    if (disable3D || viewMode !== '3d' || !hasFilteredBooks || !shelfRef.current) return;
    const scene = new BookshelfScene(shelfRef.current, {
      onSelectBook,
      onHoverBook: setHoveredBook,
      onContextMenuBook: (book) => {
        setInspectedBook(book);
        setConfirmDeleteId(null);
      },
    });
    sceneRef.current = scene;
    return () => {
      scene.destroy();
      sceneRef.current = null;
    };
  }, [disable3D, viewMode, hasFilteredBooks, onSelectBook]);

  useEffect(() => {
    sceneRef.current?.setBooks(filtered);
  }, [filtered, viewMode, hasFilteredBooks]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onUploadFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      className="lp-library-shell"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDrop}
    >
      <header className="lp-library-header">
        <div className="lp-brand">
          <BookOpen size={22} />
          <div>
            <h1>LocalPaper</h1>
            <span className="lp-subtitle">Self-Hosted 3D Library</span>
          </div>
        </div>

        <div className="lp-library-controls">
          <div className="lp-search-box">
            <Search size={15} />
            <input
              type="search"
              placeholder="Search titles, authors, formats..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="lp-search-clear"
                onClick={() => setQuery('')}
                aria-label="Clear search input"
                title="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="lp-view-toggle">
            <button
              className={`lp-icon-btn ${viewMode === '3d' ? 'active' : ''}`}
              onClick={() => setViewMode('3d')}
              title="3D Bookshelf"
              aria-label="3D Shelf View"
            >
              <Box size={16} />
            </button>
            <button
              className={`lp-icon-btn ${viewMode === 'grid' ? 'active' : ''}`}
              onClick={() => setViewMode('grid')}
              title="Grid View"
              aria-label="Grid View"
            >
              <LayoutGrid size={16} />
            </button>
          </div>

          <button
            className="lp-primary-btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            <Upload size={16} />
            <span>{uploading ? 'Uploading…' : 'Add Book'}</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            accept=".pdf,.epub,.txt,.md,.markdown,.html,.htm,.docx,.fb2,.cbz,.mobi,.azw3,.rtf,.odt"
            onChange={(e) => {
              if (e.target.files?.length) {
                onUploadFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
        </div>
      </header>

      {error && (
        <div className="lp-error-banner" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="lp-error-dismiss"
            onClick={() => onDismissError?.()}
            aria-label="Dismiss error"
            title="Dismiss"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {books.length === 0 ? (
        <div className="lp-empty-state">
          <div className="lp-empty-card">
            <BookOpen size={44} className="lp-empty-icon" />
            <h2>Your wooden shelf is empty</h2>
            <p>
              Drop any book here — <strong>PDF, EPUB, TXT, Markdown, HTML, DOCX, FB2, CBZ</strong>{' '}
              (plus MOBI/AZW3/RTF/ODT with Calibre) — to bind it into a 3D tactile volume.
            </p>
            <button
              className="lp-primary-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
            >
              <Upload size={16} />
              <span>Upload Your First Book</span>
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="lp-empty-state">
          <div className="lp-empty-card">
            <Search size={38} className="lp-empty-icon" />
            <h2>No books match “{query.trim()}”</h2>
            <p>Try a different title, author, or format, or clear your search filter.</p>
            <button
              type="button"
              className="lp-primary-btn"
              onClick={() => setQuery('')}
            >
              Clear search
            </button>
          </div>
        </div>
      ) : viewMode === '3d' ? (
        <div className="lp-shelf-stage">
          <div className="lp-canvas-stage" ref={shelfRef} />

          <button
            type="button"
            className="lp-shelf-pan-btn left"
            onClick={() => sceneRef.current?.panBy(1.8)}
            aria-label="Pan shelf left"
            title="Pan shelf left"
          >
            <ChevronLeft size={20} />
          </button>
          <button
            type="button"
            className="lp-shelf-pan-btn right"
            onClick={() => sceneRef.current?.panBy(-1.8)}
            aria-label="Pan shelf right"
            title="Pan shelf right"
          >
            <ChevronRight size={20} />
          </button>

          <div className="lp-shelf-count">
            {filtered.length} {filtered.length === 1 ? 'book' : 'books'}
          </div>

          {hoveredBook && !inspectedBook && (
            <div className="lp-shelf-tooltip">
              <strong>{hoveredBook.title}</strong>
              {hoveredBook.author && <span>{hoveredBook.author}</span>}
              <small>
                {hoveredBook.format.toUpperCase()} · {hoveredBook.pageCount} pages · p.{' '}
                {hoveredBook.currentPage} · Click to open · Right-click for options
              </small>
            </div>
          )}

          {inspectedBook && (
            <div className="lp-shelf-action-card" role="dialog" aria-label="Book options">
              <div className="lp-shelf-action-meta">
                <strong>{inspectedBook.title}</strong>
                {inspectedBook.author && <span>{inspectedBook.author}</span>}
                <small>
                  {inspectedBook.format.toUpperCase()} · p. {inspectedBook.currentPage}/
                  {inspectedBook.pageCount}
                </small>
              </div>
              <div className="lp-shelf-action-buttons">
                <button
                  type="button"
                  className="lp-primary-btn"
                  onClick={() => onSelectBook(inspectedBook)}
                >
                  Open Book
                </button>
                {confirmDeleteId === inspectedBook.id ? (
                  <div className="lp-inline-confirm">
                    <button
                      type="button"
                      className="lp-confirm-btn danger"
                      onClick={() => {
                        const targetId = inspectedBook.id;
                        setConfirmDeleteId(null);
                        setInspectedBook(null);
                        onDeleteBook(targetId);
                      }}
                      aria-label={`Confirm delete ${inspectedBook.title}`}
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      className="lp-confirm-btn"
                      onClick={() => setConfirmDeleteId(null)}
                      aria-label="Cancel delete"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="lp-glass-btn danger"
                    onClick={() => setConfirmDeleteId(inspectedBook.id)}
                    aria-label={`Delete ${inspectedBook.title}`}
                  >
                    <Trash2 size={14} />
                    <span>Delete</span>
                  </button>
                )}
                <button
                  type="button"
                  className="lp-glass-btn"
                  onClick={() => {
                    setInspectedBook(null);
                    setConfirmDeleteId(null);
                  }}
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <main className="lp-grid-container">
          {filtered.map((book) => (
            <article key={book.id} className="lp-book-card">
              <div
                className="lp-book-cover-thumb"
                style={{ backgroundColor: book.coverColor }}
                onClick={() => onSelectBook(book)}
              >
                {book.hasCoverImage ? (
                  <img src={`/api/books/${book.id}/cover`} alt={book.title} />
                ) : (
                  <div className="lp-cover-fallback">
                    <span className="lp-cover-title">{book.title}</span>
                    {book.author && <span className="lp-cover-author">{book.author}</span>}
                  </div>
                )}
                <span className="lp-format-badge">{book.format.toUpperCase()}</span>
              </div>

              <div className="lp-book-card-footer">
                <div className="lp-book-meta" onClick={() => onSelectBook(book)}>
                  <h3>{book.title}</h3>
                  <p>
                    {book.author || 'Unknown Author'} · p. {book.currentPage}/{book.pageCount}
                  </p>
                </div>
                {confirmDeleteId === book.id ? (
                  <div className="lp-inline-confirm">
                    <button
                      type="button"
                      className="lp-confirm-btn danger"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        onDeleteBook(book.id);
                      }}
                      aria-label={`Confirm delete ${book.title}`}
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      className="lp-confirm-btn"
                      onClick={() => setConfirmDeleteId(null)}
                      aria-label="Cancel delete"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    className="lp-icon-btn danger"
                    onClick={() => setConfirmDeleteId(book.id)}
                    aria-label={`Delete ${book.title}`}
                    title="Delete book"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </article>
          ))}
        </main>
      )}

      {isDragging && (
        <div className="lp-drop-overlay">
          <div className="lp-drop-box">
            <Upload size={42} />
            <p>Drop your books to add them to LocalPaper</p>
          </div>
        </div>
      )}
    </div>
  );
};
