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

  const refreshLibrary = useCallback(async () => {
    try {
      const list = await fetchBooks();
      setBooks(list);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    refreshLibrary();
    fetchSettings()
      .then(setSettings)
      .catch(() => {});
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
        onBack={() => {
          setActiveBook(null);
          refreshLibrary();
        }}
      />
    );
  }

  return (
    <LibraryView
      books={books}
      uploading={uploading}
      error={error}
      onUploadFiles={handleUploadFiles}
      onSelectBook={setActiveBook}
      onDeleteBook={handleDeleteBook}
    />
  );
};
