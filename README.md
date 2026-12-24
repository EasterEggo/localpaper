# LocalPaper

A self-hosted 3D tactile book reader and personal digital library inspired by [Folio](https://proclus381.github.io/folio/).

## Features

- **Multi-Format Book Ingestion**: Upload books in **PDF, EPUB, TXT, Markdown, HTML, DOCX, FB2, CBZ** natively (zero external dependencies), plus **MOBI, AZW3, RTF, ODT** when Calibre (`ebook-convert`) is installed.
- **3D Open Book Reader**: Real-time Three.js open book with hardcover boards, spine, dynamic page stacks, and physics-driven page-curl deformation.
- **Scroll-to-Turn**: Mouse wheel and trackpad scrolling smoothly curls and turns pages with paper-weight inertia (plus arrow keys, spacebar, and page scrubber).
- **Direct 3D Page Annotations**: Draw directly onto the 3D book pages with **Graphite Pencil**, **Multiply-blended Highlighter Markers**, **Fountain Pen**, and **Stroke Eraser** (with Undo/Redo and automatic SQLite persistence).
- **Physical Paper & Atmospheric Settings**:
  - **Paper Color**: Ivory, Warm Cream, Bright White, Parchment, Aged Sepia, Night Slate, or custom hex tint.
  - **Lighting**: Daylight, Warm Lamp, Candlelight (animated flicker), Fireplace (warm glow), Moonlight + Brightness, Warmth, and Light Angle sliders.
  - **Age & Wear**: Procedural edge yellowing, seeded foxing spots, paper grain/fibers, creases, and gutter depth.
  - **Weight (50–200 GSM)**: Dynamically adjusts page-turn stiffness, stack thickness, and reverse-page ink show-through.
- **3D Bookshelf Library**: Interactive Three.js wooden bookshelf with embossed spines, hover pull-out, drag-and-drop upload, search, and 2D grid toggle.

## Quick Start (Self-Hosted)

Requires Node.js 22.5+ (uses built-in `node:sqlite`).

```bash
npm install
npm run build
npm start
```

Open `http://localhost:3000` in your browser. Data (books, SQLite DB, annotations, and settings) is stored in `./data` (override with `DATA_DIR` and `PORT`).

## Docker

```bash
docker compose up -d --build
```

To enable Calibre conversion for MOBI/AZW3/RTF/ODT inside Docker, set `INSTALL_CALIBRE: "true"` in `docker-compose.yml`.

## Development & Testing

```bash
# Run all unit & integration tests (Vitest + Supertest + Testing Library)
npm test

# Typecheck all workspaces
npm run typecheck

# Development mode (server + Vite HMR)
npm run dev
```

## Versioning

LocalPaper follows [Semantic Versioning](https://semver.org/) and [Conventional Commits](https://www.conventionalcommits.org/). See [CHANGELOG.md](./CHANGELOG.md).
