# Changelog

All notable changes to **LocalPaper** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.4.2] - 2026-12-24
### Added
- **Delete Book in Reader**: Added a `Delete book` (trash) button to the Reader top bar (`ReaderView.tsx` + `App.tsx`) with a 2-step inline confirmation dialog that deletes the book and returns to the library

## [1.4.1] - 2026-12-24
### Fixed
- **EPUB Repeated Running-Header / Book-Title Guard**: Added a post-parse deduplication pass in `parseEpub` (`packages/server/src/parsers/index.ts`) so any shared running-header or book-title string appearing across 3+ chapters (even when `<dc:title>` has a different subtitle) is automatically replaced with each chapter's actual heading, first short chapter line, or `Chapter N`

## [1.4.0] - 2026-12-24
### Added
- **Magnifier Lens Tool**: Added a magnifying glass tool to the left toolbar (`AnnotationToolbar.tsx`) that follows the cursor over 3D book pages via Three.js raycasting, rendering a circular high-DPI zoomed lens directly from the `1024×1440` page canvases with adjustable Zoom (`1.4×–3.6×`) and Radius (`65–145px`) sliders and `Escape` to exit

## [1.3.2] - 2026-12-24
### Added
- **PDF Zoom & Margin Trim** (`pdfScale` in `ReaderSettings`, `85%–160%` slider in `SettingsDrawer`): trims outer PDF margin/header whitespace and enlarges PDF body text crisply while keeping OCR marker highlighting aligned

### Fixed
- **EPUB TOC Book-Title Repetition**: Parsed both EPUB3 `nav` and EPUB2 `toc.ncx` and selected whichever is richer (so a 1-entry `nav` no longer shadows a full `toc.ncx`), added basename fallback matching, and prevented `<title>` / `<h1>` matching the book title from overwriting every chapter name

## [1.3.1] - 2026-12-24
### Fixed
- **Zero-flash page turns**: Raised turning-page mesh Z-floor (`deformTurningPage`) strictly above the arched static left/right page meshes so the old or incoming page never pokes through at the start (`p ≈ 0`) or end (`p ≈ 1`) of a page flip
- **EPUB subchapter extraction & nested dropdowns**: Split multi-heading spine files (`h1` + `h2`) even in multi-chapter EPUBs, used case-insensitive ZIP lookup for covers, inferred nested levels for flat `tocLevel: 0` EPUBs with numbered subchapters (`1.2`, `1.2.1`), and fixed OCR marker highlight height scaling (`CANVAS_H / CANVAS_W`)

## [1.3.0] - 2026-12-24
### Added
- Hierarchical TOC tree (`tocTree.ts`, nested PDF outlines) and collapsible `TocPopover` where subchapters are hidden by default in a dropdown menu until expanded

### Fixed
- Eliminated page-flip flashing by awaiting `onTurnStart` before revealing the turning page mesh and flushing landing page textures synchronously (`flushSideTextureNow`) before `renderer.render()`

## [1.2.0] - 2026-12-24
### Added
- **OCR / Text-Snapping Marker Highlighter** (`snapMarkerToTextLines`): drags with the Marker tool automatically snap to selectable/OCR text lines on both PDFs (`getTextContent`) and reflowable books, with multi-line support and freehand fallback on margins/images
- **PDF Outlines / Bookmarks** (`PdfPageProvider.getOutline`): PDFs now display their embedded Table of Contents in the unified Chapters drawer
- **High-DPI PDF Auto-Crop** (`1024×1440`): automatically trims excessive empty PDF whitespace margins and scales content up 25–45% for comfortable reading
- Multilingual TXT chapter detection (`Chapter`, `Capítulo`, `Chapitre`, `Kapitel`, Roman numerals) and case-insensitive EPUB ZIP + namespace-safe `toc.ncx` lookups

### Fixed
- Page-turn stutter eliminated via cached procedural paper backgrounds (`paperBgCache`) and zero-re-render turn hand-off on animation completion

## [1.1.0] - 2026-12-24
### Added
- EPUB2 `toc.ncx` and EPUB3 `nav` chapter title extraction, namespace-agnostic OPF parsing, and single-file multi-heading chapter splitting
- `evaluateWheelTurnIntent` and `computeTurnDurationMs` in `@localpaper/shared` with unit tests for instant 1-scroll page turns
- Base-page canvas caching (`renderBasePageToCanvas` + `compositePageWithAnnotations`) and frame-coalesced single-side WebGL texture uploads for lag-free 60–120fps drawing
- Dynamic viewport-fitting 3D camera (`fitCameraToBook`), left-side vertical annotation rail, and auto-hiding top/bottom reader bars

### Fixed
- EPUB chapters failing to appear in the Chapters TOC drawer (now matches by `chapterId` and displays all detected chapters)
- Multi-scroll requirement and stutter when turning pages via mouse wheel
- Drawing lag caused by re-rendering paper grain/foxing/text across all 4 canvases on every pointermove

## [1.0.0] - 2026-12-24
### Added
- Production single-port self-hosting (`npm run build && npm start`)
- Multi-stage `Dockerfile` (with optional Calibre build arg) and `docker-compose.yml`
- Comprehensive `README.md` documenting self-hosting, Docker, supported formats, and TDD workflow

## [0.6.0] - 2026-12-24
### Added
- Folio-inspired Three.js 3D wooden bookshelf (`BookshelfScene.ts`) with embossed book spines, page-count thickness, hover pull-out, and horizontal scroll panning
- `LibraryView.tsx` with 3D Shelf / 2D Grid toggle, drag-and-drop multi-format upload, search filtering, and book deletion
- Full application shell (`App.tsx`, `styles.css`) and component tests (`LibraryView.test.tsx`)

## [0.5.0] - 2026-12-24
### Added
- 3D raycasted page annotations (`ReaderView.tsx` + `AnnotationToolbar.tsx`) supporting Graphite Pencil, Multiply-blended Highlighter Markers, Fountain Pen, and Stroke Eraser
- Per-page Undo/Redo (`Ctrl+Z`/`Ctrl+Y`), spread clearing, and automatic server persistence
- Keyboard navigation (`ArrowLeft`/`ArrowRight`/`Space`), page scrubber, and Chapter TOC drawer

## [0.4.0] - 2026-12-24
### Added
- Three.js 3D Open Book scene (`BookScene.ts`) with hardcover boards, spine, dynamic page stacks, and real-time deforming page-curl mesh
- Smooth scroll-to-turn interaction driven by paper weight stiffness & inertia
- Dynamic 3D lighting rig with presets (Daylight, Warm Lamp, Candlelight flicker, Fireplace glow, Moonlight) and brightness, warmth, and light angle controls
- `SettingsDrawer` UI for paper color, lighting, age, wear, weight (GSM), and typography with component tests

## [0.3.0] - 2026-12-24
### Added
- Deterministic reflowable text paginator (`paginator.ts`) with pluggable text measurement
- Procedural paper canvas renderer (`paperRenderer.ts`) with color presets, custom hex, grain, aging/foxing, wear/creases, spine gutter shading, and GSM-driven reverse-page show-through
- PDF.js offscreen page renderer (`pdfRenderer.ts`)
- Immutable Undo/Redo & stroke-level eraser history controller (`annotationStore.ts`)
- Unit tests for pagination, paper color resolution, seeded aging, and annotation history

## [0.2.0] - 2026-12-24
### Added
- Self-hosted Express + `node:sqlite` backend (`packages/server`)
- Multi-format native book ingestion parsers: PDF, EPUB, TXT, Markdown, HTML, DOCX, FB2, CBZ, plus optional Calibre (`ebook-convert`) fallback for MOBI/AZW3/RTF/ODT
- REST API for book upload/deletion, reading progress, per-page annotations, and reader settings
- Unit and Supertest integration test suite (`parsers.test.ts`, `api.test.ts`)

## [0.1.0] - 2026-12-24
### Added
- Initial npm workspaces monorepo (`packages/shared`, `packages/server`, `packages/web`)
- Shared Zod schemas for books, reader settings, paper physics, lighting, and annotations
- Pure page-curl 3D vertex deformation math, paper weight (GSM) physical properties, scroll-to-turn inertia, and stroke hit-testing with full unit test coverage
