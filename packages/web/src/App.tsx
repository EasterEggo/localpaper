import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  DEFAULT_READER_SETTINGS,
  type BookMetadata,
  type ReaderSettings,
} from '@localpaper/shared';
import {
  deleteBook,
  fetchBooks,
  fetchSettings,
  saveSettings,
  uploadBook,
} from './api.js';
import { LibraryView } from './components/LibraryView.js';
import { ReaderView } from './components/ReaderView.js';

export const App: React.FC = () => {
  const [books, setBooks] = useState<BookMetadata[]>([]);
  const [activeBook, setActiveBook] = useState<BookMetadata | null>(null);
  const [settings, setSettings] = useState<ReaderSettings>(DEFAULT_READER_SETTINGS);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const settingsTimer = useRef<number | null>(null);
  const booksRef = useRef<BookMetadata[]>(books);
  booksRef.current = books;

  const refreshLibrary = useCallback(async () => {
    try {
      const list = await fetchBooks();
      setBooks(list);
      return list;
    } catch (err) {
      setError((err as Error).message);
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchBooks()
      .then((list) => {
        if (cancelled) return;
        setBooks(list);
        const match = /^#\/book\/([^/]+)$/.exec(window.location.hash);
        if (match) {
          let targetId = match[1];
          try {
            targetId = decodeURIComponent(targetId);
          } catch {
            // keep raw
          }
          const found = list.find((b) => b.id === targetId);
          if (found) {
            setActiveBook(found);
          } else {
            window.history.replaceState(
              null,
              '',
              window.location.pathname + window.location.search
            );
          }
        }
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      });

    fetchSettings()
      .then((s) => {
        if (!cancelled) setSettings(s);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const match = /^#\/book\/([^/]+)$/.exec(window.location.hash);
      if (match) {
        let targetId = match[1];
        try {
          targetId = decodeURIComponent(targetId);
        } catch {
          // keep raw
        }
        const found = booksRef.current.find((b) => b.id === targetId);
        if (found) {
          setActiveBook(found);
        }
      } else {
        setActiveBook(null);
        refreshLibrary();
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [refreshLibrary]);

  const handleSelectBook = useCallback((book: BookMetadata) => {
    const nextHash = `#/book/${encodeURIComponent(book.id)}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    setActiveBook(book);
  }, []);

  const handleBack = useCallback(() => {
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    setActiveBook(null);
    refreshLibrary();
  }, [refreshLibrary]);

  const handleSettingsChange = useCallback((next: ReaderSettings) => {
    setSettings(next);
    if (settingsTimer.current) window.clearTimeout(settingsTimer.current);
    settingsTimer.current = window.setTimeout(() => {
      saveSettings(next).catch(() => {});
    }, 350);
  }, []);

  const handleUploadFiles = useCallback(
    async (files: FileList | File[]) => {
      setUploading(true);
      setError(null);
      try {
        for (const file of Array.from(files)) {
          await uploadBook(file);
        }
        await refreshLibrary();
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setUploading(false);
      }
    },
    [refreshLibrary]
  );

  const handleDeleteBook = useCallback(
    async (id: string) => {
      try {
        await deleteBook(id);
        setBooks((prev) => prev.filter((b) => b.id !== id));
        setActiveBook((prev) => {
          if (prev?.id === id) {
            if (window.location.hash) {
              window.history.replaceState(
                null,
                '',
                window.location.pathname + window.location.search
              );
            }
            return null;
          }
          return prev;
        });
      } catch (err) {
        setError((err as Error).message);
      }
    },
    []
  );

  if (activeBook) {
    return (
      <ReaderView
        book={activeBook}
        settings={settings}
        onSettingsChange={handleSettingsChange}
        onBack={handleBack}
        onDeleteBook={handleDeleteBook}
      />
    );
  }

  return (
    <LibraryView
      books={books}
      uploading={uploading}
      error={error}
      onUploadFiles={handleUploadFiles}
      onSelectBook={handleSelectBook}
      onDeleteBook={handleDeleteBook}
      onDismissError={() => setError(null)}
    />
  );
};
