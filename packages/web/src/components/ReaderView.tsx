import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  BookOpen,
} from 'lucide-react';
import {
  snapMarkerToTextLines,
  type AnnotationStroke,
  type BookMetadata,
  type Chapter,
  type ReaderSettings,
  type TextLineBox,
} from '@localpaper/shared';
import {
  fetchBookAnnotations,
  fetchCbzManifest,
  fetchReflowableContent,
  saveBookProgress,
  savePageAnnotations,
} from '../api.js';
import { paginateChapters, type PaginatedPage } from '../engine/paginator.js';
import {
  compositePageWithAnnotations,
  extractReflowableTextLines,
  renderBasePageToCanvas,
  renderPageToCanvas,
} from '../engine/paperRenderer.js';
import { PdfPageProvider, type PdfOutlineItem } from '../engine/pdfRenderer.js';
import { AnnotationHistory } from '../engine/annotationStore.js';
import { BookScene, type PagePointerHit } from '../three/BookScene.js';
import { AnnotationToolbar, type ToolState } from './AnnotationToolbar.js';
import { SettingsDrawer } from './SettingsDrawer.js';

const CANVAS_W = 1024;
const CANVAS_H = 1440;

interface ReaderViewProps {
  book: BookMetadata;
  settings: ReaderSettings;
  onSettingsChange: (next: ReaderSettings) => void;
  onBack: () => void;
}

function makeOffscreenCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = CANVAS_W;
  c.height = CANVAS_H;
  return c;
}

export const ReaderView: React.FC<ReaderViewProps> = ({
  book,
  settings,
  onSettingsChange,
  onBack,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<BookScene | null>(null);
  const pdfRef = useRef<PdfPageProvider | null>(null);
  const cbzImagesRef = useRef<Map<number, HTMLImageElement>>(new Map());

  const canvasesRef = useRef<{
    left: HTMLCanvasElement;
    right: HTMLCanvasElement;
    baseLeft: HTMLCanvasElement;
    baseRight: HTMLCanvasElement;
    turnFront: HTMLCanvasElement;
    turnBack: HTMLCanvasElement;
    turnBaseBack: HTMLCanvasElement;
    turnBaseFront: HTMLCanvasElement;
  } | null>(null);

  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [pdfOutline, setPdfOutline] = useState<PdfOutlineItem[]>([]);
  const [pages, setPages] = useState<PaginatedPage[]>([]);
  const [totalPages, setTotalPages] = useState<number>(Math.max(2, book.pageCount));
  const [leftPage, setLeftPage] = useState<number>(
    book.currentPage % 2 === 0 ? Math.max(1, book.currentPage - 1) : Math.max(1, book.currentPage)
  );
  const [loading, setLoading] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);

  const [toolState, setToolState] = useState<ToolState>({
    tool: 'read',
    color: '#2b2a29',
    width: 2.5,
    opacity: 0.85,
  });
  const toolStateRef = useRef(toolState);
  toolStateRef.current = toolState;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const leftPageRef = useRef(leftPage);
  leftPageRef.current = leftPage;

  const totalPagesRef = useRef(totalPages);
  totalPagesRef.current = totalPages;

  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  // Prevents redundant full spread re-render right after a zero-stutter turn hand-off
  const skipNextSpreadRenderRef = useRef(false);

  // Per-page annotation history
  const historiesRef = useRef<Map<number, AnnotationHistory>>(new Map());
  const activeDragRef = useRef<{
    side: 'left' | 'right';
    pageNum: number;
    startHit: PagePointerHit;
    freehandStroke: AnnotationStroke;
    snappedStrokes: AnnotationStroke[];
  } | null>(null);
  const [, setHistoryTick] = useState(0);

  const getHistory = useCallback((pageNum: number): AnnotationHistory => {
    let h = historiesRef.current.get(pageNum);
    if (!h) {
      h = new AnnotationHistory([]);
      historiesRef.current.set(pageNum, h);
    }
    return h;
  }, []);

  const getStrokesWithActive = useCallback(
    (pageNum: number): AnnotationStroke[] => {
      const saved = getHistory(pageNum).current;
      const active = activeDragRef.current;
      if (active && active.pageNum === pageNum) {
        if (active.snappedStrokes.length > 0) {
          return [...saved, ...active.snappedStrokes];
        }
        return [...saved, active.freehandStroke];
      }
      return saved;
    },
    [getHistory]
  );

  const getPageTextLines = useCallback(
    (pageNum: number): TextLineBox[] => {
      if (book.format === 'pdf' && pdfRef.current) {
        return pdfRef.current.getCachedTextLines(pageNum);
      }
      if (book.layoutType === 'reflowable') {
        const pg = pageNum >= 1 && pageNum <= pagesRef.current.length
          ? pagesRef.current[pageNum - 1]
          : undefined;
        return extractReflowableTextLines(pg, CANVAS_W, CANVAS_H);
      }
      return [];
    },
    [book.format, book.layoutType]
  );

  const persistPage = useCallback(
    (pageNum: number) => {
      const strokes = getHistory(pageNum).current;
      savePageAnnotations(book.id, pageNum, strokes).catch(() => {});
    },
    [book.id, getHistory]
  );

  // Load book content, PDF outlines, & annotations
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPdfOutline([]);
    setChapters([]);

    async function load() {
      const allAnnot = await fetchBookAnnotations(book.id).catch(() => ({}));
      if (cancelled) return;
      historiesRef.current.clear();
      for (const [pStr, strokes] of Object.entries(allAnnot)) {
        historiesRef.current.set(Number(pStr), new AnnotationHistory(strokes));
      }

      if (book.format === 'pdf') {
        const provider = new PdfPageProvider();
        pdfRef.current = provider;
        const count = await provider.load(`/api/books/${book.id}/content`);
        const outline = await provider.getOutline().catch(() => []);
        if (!cancelled) {
          setTotalPages(Math.max(1, count));
          setPdfOutline(outline);
          setLoading(false);
        }
      } else if (book.format === 'cbz') {
        const manifest = await fetchCbzManifest(book.id);
        if (!cancelled) {
          setTotalPages(Math.max(1, manifest.length));
          setLoading(false);
        }
      } else {
        const content = await fetchReflowableContent(book.id);
        if (!cancelled) {
          setChapters(content.chapters);
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      cancelled = true;
      pdfRef.current?.destroy();
      pdfRef.current = null;
      cbzImagesRef.current.clear();
    };
  }, [book.id, book.format]);

  // Repaginate reflowable books when chapters or typography settings change
  useEffect(() => {
    if (book.layoutType !== 'reflowable' || chapters.length === 0) return;
    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d');
    const paginated = paginateChapters(chapters, {
      pageWidth: CANVAS_W,
      pageHeight: CANVAS_H,
      fontSize: settings.fontSize,
      fontFamily: settings.fontFamily,
      measureText: mCtx
        ? (text, fs, bold, mono) => {
            mCtx.font = `${bold ? 'bold' : 'normal'} ${fs}px ${mono ? 'monospace' : 'serif'}`;
            return mCtx.measureText(text).width;
          }
        : undefined,
    });
    setPages(paginated);
    setTotalPages(Math.max(1, paginated.length));
  }, [chapters, book.layoutType, settings.fontSize, settings.fontFamily]);

  // Unified TOC items for both reflowable books and PDFs
  const tocItems = useMemo(() => {
    if (book.format === 'pdf') {
      return pdfOutline;
    }
    return chapters.map((ch) => {
      const targetPage =
        pages.find((p) => p.chapterId === ch.id)?.pageNumber ??
        pages.find((p) => p.chapterTitle === ch.title)?.pageNumber ??
        1;
      return { id: ch.id, title: ch.title, pageNumber: targetPage };
    });
  }, [book.format, pdfOutline, chapters, pages]);

  const loadFixedPage = useCallback(
    async (pageNum: number): Promise<HTMLCanvasElement | HTMLImageElement | null> => {
      if (pageNum < 1 || pageNum > totalPagesRef.current) return null;
      if (book.format === 'pdf' && pdfRef.current) {
        return pdfRef.current.renderPage(pageNum, CANVAS_W, CANVAS_H);
      }
      if (book.format === 'cbz') {
        const cached = cbzImagesRef.current.get(pageNum);
        if (cached) return cached;
        return new Promise((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            cbzImagesRef.current.set(pageNum, img);
            resolve(img);
          };
          img.onerror = () => resolve(null);
          img.src = `/api/books/${book.id}/pages/${pageNum}`;
        });
      }
      return null;
    },
    [book.format, book.id]
  );

  /** Fast annotation-only re-composite onto a single side (<0.5ms) */
  const recompositeSide = useCallback(
    (side: 'left' | 'right') => {
      const canvases = canvasesRef.current;
      if (!canvases) return;
      const pageNum = side === 'left' ? leftPageRef.current : leftPageRef.current + 1;
      const target = side === 'left' ? canvases.left : canvases.right;
      const base = side === 'left' ? canvases.baseLeft : canvases.baseRight;
      compositePageWithAnnotations(target, base, getStrokesWithActive(pageNum));
      sceneRef.current?.markSideTextureDirty(side);
    },
    [getStrokesWithActive]
  );

  /** Full render of baseLeft & baseRight + annotations */
  const renderSpread = useCallback(async () => {
    const canvases = canvasesRef.current;
    if (!canvases) return;

    const lp = leftPageRef.current;
    const rp = lp + 1;
    const curSettings = settingsRef.current;
    const tot = totalPagesRef.current;
    const allPages = pagesRef.current;
    const reflow = (p: number) => (p >= 1 && p <= allPages.length ? allPages[p - 1] : undefined);

    const [fixedLeft, fixedRight, fixedNextLeft, fixedPrevRight] =
      book.layoutType === 'fixed'
        ? await Promise.all([
            loadFixedPage(lp),
            loadFixedPage(rp),
            loadFixedPage(rp + 1),
            loadFixedPage(lp - 1),
          ])
        : [null, null, null, null];

    renderBasePageToCanvas(canvases.baseLeft, {
      side: 'left',
      pageNumber: lp,
      totalPages: tot,
      settings: curSettings,
      reflowablePage: reflow(lp),
      reverseReflowablePage: reflow(lp - 1),
      fixedContentCanvas: fixedLeft,
      reverseFixedCanvas: fixedPrevRight,
      bookTitle: book.title,
    });

    renderBasePageToCanvas(canvases.baseRight, {
      side: 'right',
      pageNumber: rp,
      totalPages: tot,
      settings: curSettings,
      reflowablePage: reflow(rp),
      reverseReflowablePage: reflow(rp + 1),
      fixedContentCanvas: fixedRight,
      reverseFixedCanvas: fixedNextLeft,
      bookTitle: book.title,
    });

    compositePageWithAnnotations(canvases.left, canvases.baseLeft, getStrokesWithActive(lp));
    compositePageWithAnnotations(canvases.right, canvases.baseRight, getStrokesWithActive(rp));

    sceneRef.current?.setBookMeta(book.coverColor, tot, lp);
    sceneRef.current?.markTexturesDirty();

    // Warm up next PDF spread in background so next page turn is instant
    if (book.format === 'pdf') {
      loadFixedPage(lp + 2).catch(() => {});
      loadFixedPage(lp + 3).catch(() => {});
    }
  }, [book.coverColor, book.format, book.layoutType, book.title, getStrokesWithActive, loadFixedPage]);

  /**
   * Prepares turning sheet + reveals incoming underneath page immediately.
   * Also stores base canvas for zero-stutter hand-off when the turn finishes!
   */
  const prepareTurnBuffers = useCallback(
    async (direction: 1 | -1) => {
      const canvases = canvasesRef.current;
      if (!canvases) return;

      const lp = leftPageRef.current;
      const rp = lp + 1;
      const curSettings = settingsRef.current;
      const tot = totalPagesRef.current;
      const allPages = pagesRef.current;
      const reflow = (p: number) => (p >= 1 && p <= allPages.length ? allPages[p - 1] : undefined);

      if (direction === 1) {
        const nextLp = lp + 2;
        const nextRp = lp + 3;

        const [fixedNextLeft, fixedNextRight] =
          book.layoutType === 'fixed'
            ? await Promise.all([loadFixedPage(nextLp), loadFixedPage(nextRp)])
            : [null, null];

        // Current right page becomes turning front
        canvases.turnFront.getContext('2d')?.drawImage(canvases.right, 0, 0);

        // Render next left base + composited onto turnBack
        renderBasePageToCanvas(canvases.turnBaseBack, {
          side: 'left',
          pageNumber: nextLp,
          totalPages: tot,
          settings: curSettings,
          reflowablePage: reflow(nextLp),
          reverseReflowablePage: reflow(rp),
          fixedContentCanvas: fixedNextLeft,
          bookTitle: book.title,
        });
        compositePageWithAnnotations(
          canvases.turnBack,
          canvases.turnBaseBack,
          getStrokesWithActive(nextLp)
        );

        // Reveal upcoming right page underneath
        renderBasePageToCanvas(canvases.baseRight, {
          side: 'right',
          pageNumber: nextRp,
          totalPages: tot,
          settings: curSettings,
          reflowablePage: reflow(nextRp),
          reverseReflowablePage: reflow(nextRp + 1),
          fixedContentCanvas: fixedNextRight,
          bookTitle: book.title,
        });
        compositePageWithAnnotations(
          canvases.right,
          canvases.baseRight,
          getStrokesWithActive(nextRp)
        );
      } else {
        const prevLp = Math.max(1, lp - 2);
        const prevRp = lp - 1;

        const [fixedPrevLeft, fixedPrevRight] =
          book.layoutType === 'fixed'
            ? await Promise.all([loadFixedPage(prevLp), loadFixedPage(prevRp)])
            : [null, null];

        // Current left page becomes turning back
        canvases.turnBack.getContext('2d')?.drawImage(canvases.left, 0, 0);

        // Render prev right base + composited onto turnFront
        renderBasePageToCanvas(canvases.turnBaseFront, {
          side: 'right',
          pageNumber: prevRp,
          totalPages: tot,
          settings: curSettings,
          reflowablePage: reflow(prevRp),
          reverseReflowablePage: reflow(lp),
          fixedContentCanvas: fixedPrevRight,
          bookTitle: book.title,
        });
        compositePageWithAnnotations(
          canvases.turnFront,
          canvases.turnBaseFront,
          getStrokesWithActive(prevRp)
        );

        // Reveal previous left page underneath
        renderBasePageToCanvas(canvases.baseLeft, {
          side: 'left',
          pageNumber: prevLp,
          totalPages: tot,
          settings: curSettings,
          reflowablePage: reflow(prevLp),
          reverseReflowablePage: reflow(prevLp - 1),
          fixedContentCanvas: fixedPrevLeft,
          bookTitle: book.title,
        });
        compositePageWithAnnotations(
          canvases.left,
          canvases.baseLeft,
          getStrokesWithActive(prevLp)
        );
      }

      sceneRef.current?.markTexturesDirty();
    },
    [book.layoutType, book.title, getStrokesWithActive, loadFixedPage]
  );

  const prepareTurnRef = useRef(prepareTurnBuffers);
  prepareTurnRef.current = prepareTurnBuffers;

  const canTurn = useCallback((direction: 1 | -1): boolean => {
    if (direction === 1) {
      return leftPageRef.current + 2 <= totalPagesRef.current;
    }
    return leftPageRef.current > 1;
  }, []);

  /**
   * Zero-stutter hand-off: copies the already-rendered turning face onto the landing static page
   * in <0.2ms without re-rendering either page!
   */
  const commitTurn = useCallback(
    (direction: 1 | -1) => {
      const canvases = canvasesRef.current;
      if (canvases) {
        if (direction === 1) {
          canvases.baseLeft.getContext('2d')?.drawImage(canvases.turnBaseBack, 0, 0);
          canvases.left.getContext('2d')?.drawImage(canvases.turnBack, 0, 0);
          sceneRef.current?.markSideTextureDirty('left');
        } else {
          canvases.baseRight.getContext('2d')?.drawImage(canvases.turnBaseFront, 0, 0);
          canvases.right.getContext('2d')?.drawImage(canvases.turnFront, 0, 0);
          sceneRef.current?.markSideTextureDirty('right');
        }
      }

      skipNextSpreadRenderRef.current = true;
      setLeftPage((prev) => {
        const maxOdd =
          totalPagesRef.current % 2 === 0
            ? Math.max(1, totalPagesRef.current - 1)
            : Math.max(1, totalPagesRef.current);
        const next = Math.min(maxOdd, Math.max(1, prev + direction * 2));
        if (next !== prev) {
          sceneRef.current?.setBookMeta(book.coverColor, totalPagesRef.current, next);
          saveBookProgress(book.id, next).catch(() => {});
          // Warm up next PDF spread in background
          if (book.format === 'pdf') {
            loadFixedPage(next + 2).catch(() => {});
            loadFixedPage(next + 3).catch(() => {});
          }
        }
        return next;
      });
    },
    [book.coverColor, book.format, book.id, loadFixedPage]
  );

  // Mount Three.js BookScene
  useEffect(() => {
    if (!mountRef.current) return;
    const canvases = {
      left: makeOffscreenCanvas(),
      right: makeOffscreenCanvas(),
      baseLeft: makeOffscreenCanvas(),
      baseRight: makeOffscreenCanvas(),
      turnFront: makeOffscreenCanvas(),
      turnBack: makeOffscreenCanvas(),
      turnBaseBack: makeOffscreenCanvas(),
      turnBaseFront: makeOffscreenCanvas(),
    };
    canvasesRef.current = canvases;

    const handlePointerDown = (hit: PagePointerHit) => {
      const ts = toolStateRef.current;
      const pageNum = hit.side === 'left' ? leftPageRef.current : leftPageRef.current + 1;
      if (pageNum > totalPagesRef.current) return;

      if (ts.tool === 'eraser') {
        const erased = getHistory(pageNum).eraseAt({ x: hit.x, y: hit.y }, 0.03);
        if (erased) {
          setHistoryTick((t) => t + 1);
          persistPage(pageNum);
          recompositeSide(hit.side);
        }
        return;
      }

      if (ts.tool === 'pencil' || ts.tool === 'marker' || ts.tool === 'pen') {
        activeDragRef.current = {
          side: hit.side,
          pageNum,
          startHit: hit,
          freehandStroke: {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            tool: ts.tool,
            color: ts.color,
            width: ts.width,
            opacity: ts.opacity,
            points: [{ x: hit.x, y: hit.y }],
          },
          snappedStrokes: [],
        };
        recompositeSide(hit.side);
      }
    };

    const handlePointerMove = (hit: PagePointerHit) => {
      const ts = toolStateRef.current;
      const pageNum = hit.side === 'left' ? leftPageRef.current : leftPageRef.current + 1;

      if (ts.tool === 'eraser') {
        const erased = getHistory(pageNum).eraseAt({ x: hit.x, y: hit.y }, 0.03);
        if (erased) {
          setHistoryTick((t) => t + 1);
          persistPage(pageNum);
          recompositeSide(hit.side);
        }
        return;
      }

      const active = activeDragRef.current;
      if (!active || active.side !== hit.side) return;

      // OCR / Text-snapping Marker highlighter
      if (ts.tool === 'marker') {
        const textLines = getPageTextLines(active.pageNum);
        const snapped = snapMarkerToTextLines(active.startHit, hit, textLines);
        if (snapped.length > 0) {
          active.snappedStrokes = snapped.map((seg, idx) => ({
            id: `${active.freehandStroke.id}-s${idx}`,
            tool: 'marker',
            color: ts.color,
            width: Math.max(10, Math.min(42, seg.height * 768 * 1.15)),
            opacity: ts.opacity,
            points: [
              { x: seg.x1, y: seg.y },
              { x: seg.x2, y: seg.y },
            ],
          }));
          recompositeSide(hit.side);
          return;
        }
        active.snappedStrokes = [];
      }

      const pts = active.freehandStroke.points;
      const last = pts[pts.length - 1];
      if (Math.hypot(hit.x - last.x, hit.y - last.y) > 0.0025) {
        pts.push({ x: hit.x, y: hit.y });
        recompositeSide(hit.side);
      }
    };

    const handlePointerUp = () => {
      const active = activeDragRef.current;
      if (!active) return;
      activeDragRef.current = null;

      const history = getHistory(active.pageNum);
      if (active.snappedStrokes.length > 0) {
        history.push([...history.current, ...active.snappedStrokes]);
      } else {
        history.addStroke(active.freehandStroke);
      }
      setHistoryTick((t) => t + 1);
      persistPage(active.pageNum);
      recompositeSide(active.side);
    };

    const scene = new BookScene(mountRef.current, settingsRef.current, canvases, {
      canTurn,
      onTurnStart: (dir) => {
        prepareTurnRef.current(dir);
      },
      onTurnComplete: commitTurn,
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
    });
    sceneRef.current = scene;

    return () => {
      scene.destroy();
      sceneRef.current = null;
    };
  }, [canTurn, commitTurn, getHistory, getPageTextLines, persistPage, recompositeSide]);

  // Sync settings to Three.js & re-render spread when needed
  useEffect(() => {
    sceneRef.current?.applySettings(settings);
    if (skipNextSpreadRenderRef.current) {
      skipNextSpreadRenderRef.current = false;
      return;
    }
    renderSpread();
  }, [settings, leftPage, pages, loading, renderSpread]);

  // Force full render when settings or pages change even if a turn just happened
  useEffect(() => {
    skipNextSpreadRenderRef.current = false;
  }, [settings, pages, loading]);

  // Sync annotation mode
  useEffect(() => {
    sceneRef.current?.setAnnotationMode(toolState.tool !== 'read');
  }, [toolState.tool]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        sceneRef.current?.triggerAnimatedTurn(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        sceneRef.current?.triggerAnimatedTurn(-1);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleUndo = () => {
    const rightH = getHistory(leftPage + 1);
    const leftH = getHistory(leftPage);
    if (rightH.canUndo) {
      rightH.undo();
      persistPage(leftPage + 1);
      recompositeSide('right');
    } else if (leftH.canUndo) {
      leftH.undo();
      persistPage(leftPage);
      recompositeSide('left');
    }
    setHistoryTick((t) => t + 1);
  };

  const handleRedo = () => {
    const rightH = getHistory(leftPage + 1);
    const leftH = getHistory(leftPage);
    if (rightH.canRedo) {
      rightH.redo();
      persistPage(leftPage + 1);
      recompositeSide('right');
    } else if (leftH.canRedo) {
      leftH.redo();
      persistPage(leftPage);
      recompositeSide('left');
    }
    setHistoryTick((t) => t + 1);
  };

  const handleClearSpread = () => {
    getHistory(leftPage).clear();
    getHistory(leftPage + 1).clear();
    persistPage(leftPage);
    persistPage(leftPage + 1);
    setHistoryTick((t) => t + 1);
    recompositeSide('left');
    recompositeSide('right');
  };

  const canUndo = getHistory(leftPage).canUndo || getHistory(leftPage + 1).canUndo;
  const canRedo = getHistory(leftPage).canRedo || getHistory(leftPage + 1).canRedo;

  return (
    <div className="lp-reader-shell">
      <div className="lp-canvas-stage" ref={mountRef} />

      {/* Auto-hiding Top HUD */}
      <div className={`lp-top-hover-zone ${tocOpen || settingsOpen ? 'pinned' : ''}`}>
        <header className="lp-reader-top">
          <button className="lp-glass-btn" onClick={onBack}>
            <ArrowLeft size={16} />
            <span>Library</span>
          </button>

          <div className="lp-book-title-pill">
            <span className="lp-book-title-text">{book.title}</span>
            {book.author && <span className="lp-book-author-text">· {book.author}</span>}
          </div>

          <div className="lp-top-actions">
            {tocItems.length > 0 && (
              <button
                className={`lp-glass-btn ${tocOpen ? 'active' : ''}`}
                onClick={() => setTocOpen((v) => !v)}
                title="Table of Contents"
              >
                <BookOpen size={16} />
                <span>Chapters ({tocItems.length})</span>
              </button>
            )}
            <button
              className={`lp-glass-btn ${settingsOpen ? 'active' : ''}`}
              onClick={() => setSettingsOpen((v) => !v)}
              title="Paper & Lighting Settings"
            >
              <SlidersHorizontal size={16} />
              <span>Paper &amp; Light</span>
            </button>
          </div>
        </header>
      </div>

      {/* Left-Side Vertical Annotation Rail */}
      <AnnotationToolbar
        state={toolState}
        canUndo={canUndo}
        canRedo={canRedo}
        onChange={setToolState}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onClearPage={handleClearSpread}
      />

      {/* Chapter TOC Popover (works for EPUB, TXT, MD, HTML, DOCX, FB2, and PDF!) */}
      {tocOpen && tocItems.length > 0 && (
        <div className="lp-toc-popover">
          <h3>Chapters</h3>
          <ul>
            {tocItems.map((item) => (
              <li key={item.id}>
                <button
                  onClick={() => {
                    const odd =
                      item.pageNumber % 2 === 0
                        ? Math.max(1, item.pageNumber - 1)
                        : Math.max(1, item.pageNumber);
                    skipNextSpreadRenderRef.current = false;
                    setLeftPage(odd);
                    saveBookProgress(book.id, odd).catch(() => {});
                    setTocOpen(false);
                  }}
                >
                  <span>{item.title}</span>
                  <span className="lp-toc-pg">{item.pageNumber}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Auto-hiding Bottom Navigation Bar */}
      <div className="lp-bottom-hover-zone">
        <div className="lp-bottom-peek-pill" aria-hidden="true">
          {leftPage}–{Math.min(totalPages, leftPage + 1)} / {totalPages}
        </div>
        <footer className="lp-reader-bottom">
          <button
            className="lp-icon-btn"
            onClick={() => sceneRef.current?.triggerAnimatedTurn(-1)}
            disabled={leftPage <= 1}
            aria-label="Previous spread"
          >
            <ChevronLeft size={18} />
          </button>

          <input
            type="range"
            className="lp-scrubber"
            aria-label="Page scrubber"
            min={1}
            max={Math.max(1, totalPages)}
            step={2}
            value={leftPage}
            onChange={(e) => {
              skipNextSpreadRenderRef.current = false;
              setLeftPage(Number(e.target.value));
            }}
          />

          <span className="lp-page-readout">
            {leftPage}–{Math.min(totalPages, leftPage + 1)} / {totalPages}
          </span>

          <button
            className="lp-icon-btn"
            onClick={() => sceneRef.current?.triggerAnimatedTurn(1)}
            disabled={leftPage + 1 >= totalPages}
            aria-label="Next spread"
          >
            <ChevronRight size={18} />
          </button>

          <span className="lp-scroll-hint">Scroll to turn</span>
        </footer>
      </div>

      <SettingsDrawer
        open={settingsOpen}
        settings={settings}
        onChange={onSettingsChange}
        onClose={() => setSettingsOpen(false)}
      />

      {loading && <div className="lp-loading-badge">Opening book…</div>}
    </div>
  );
};
