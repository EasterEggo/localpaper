import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { TextLineBox } from '@localpaper/shared';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfOutlineItem {
  id: string;
  title: string;
  pageNumber: number;
}

interface CachedPdfPage {
  canvas: HTMLCanvasElement;
  textLines: TextLineBox[];
}

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Scans a rendered white-background PDF canvas to detect the tight content bounding box,
 * trimming excessive empty PDF whitespace margins so text renders 25-45% larger and crisper.
 */
function detectContentCrop(canvas: HTMLCanvasElement): CropRect {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { x: 0, y: 0, w: width, h: height };

  const data = ctx.getImageData(0, 0, width, height).data;
  const step = 4;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      // Non-white content pixel
      if (r < 242 || g < 242 || b < 242) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }

  if (!found || maxX - minX < width * 0.15 || maxY - minY < height * 0.1) {
    return { x: 0, y: 0, w: width, h: height };
  }

  // Keep a small clean breathing margin (~3%)
  const padX = Math.round(width * 0.03);
  const padY = Math.round(height * 0.03);
  const cx = Math.max(0, minX - padX);
  const cy = Math.max(0, minY - padY);
  const cw = Math.min(width - cx, maxX - minX + padX * 2);
  const ch = Math.min(height - cy, maxY - minY + padY * 2);
  return { x: cx, y: cy, w: cw, h: ch };
}

export class PdfPageProvider {
  private doc: pdfjsLib.PDFDocumentProxy | null = null;
  private cache = new Map<number, CachedPdfPage>();

  async load(url: string): Promise<number> {
    const task = pdfjsLib.getDocument(url);
    this.doc = await task.promise;
    return this.doc.numPages;
  }

  async getOutline(): Promise<PdfOutlineItem[]> {
    if (!this.doc) return [];
    const outline = await this.doc.getOutline();
    if (!outline || outline.length === 0) return [];

    const items: PdfOutlineItem[] = [];
    const walk = async (nodes: typeof outline, depth: number) => {
      for (const node of nodes) {
        let pageNumber = 1;
        try {
          let dest = node.dest;
          if (typeof dest === 'string') {
            dest = await this.doc!.getDestination(dest);
          }
          if (Array.isArray(dest) && dest[0]) {
            const ref = dest[0];
            if (typeof ref === 'number') {
              pageNumber = ref + 1;
            } else {
              const idx = await this.doc!.getPageIndex(ref);
              pageNumber = idx + 1;
            }
          }
        } catch {
          // fallback to page 1
        }
        const prefix = depth > 0 ? '↳ '.repeat(Math.min(depth, 2)) : '';
        items.push({
          id: `pdf-toc-${items.length + 1}`,
          title: `${prefix}${node.title.trim() || `Section ${items.length + 1}`}`,
          pageNumber,
        });
        if (node.items && node.items.length > 0) {
          await walk(node.items, depth + 1);
        }
      }
    };

    await walk(outline, 0);
    return items;
  }

  async renderPageWithText(
    pageNum: number,
    targetWidth = 1024,
    targetHeight = 1440
  ): Promise<CachedPdfPage | null> {
    if (!this.doc || pageNum < 1 || pageNum > this.doc.numPages) return null;
    const cached = this.cache.get(pageNum);
    if (cached) return cached;

    const page = await this.doc.getPage(pageNum);
    const baseVp = page.getViewport({ scale: 1 });
    // Render high-DPI scratch canvas first
    const scratchScale = Math.max(1.6, Math.min(2.6, (targetWidth * 1.25) / baseVp.width));
    const vp = page.getViewport({ scale: scratchScale });

    const scratch = document.createElement('canvas');
    scratch.width = Math.round(vp.width);
    scratch.height = Math.round(vp.height);
    const sCtx = scratch.getContext('2d');
    if (!sCtx) return null;

    sCtx.fillStyle = '#ffffff';
    sCtx.fillRect(0, 0, scratch.width, scratch.height);
    await page.render({ canvas: scratch, canvasContext: sCtx, viewport: vp }).promise;

    // Auto-crop excessive empty PDF margins so PDF text fills the 3D page
    const crop = detectContentCrop(scratch);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = targetWidth;
    outCanvas.height = targetHeight;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return null;

    outCtx.fillStyle = '#ffffff';
    outCtx.fillRect(0, 0, targetWidth, targetHeight);

    const padX = Math.round(targetWidth * 0.045);
    const padY = Math.round(targetHeight * 0.035);
    const availW = targetWidth - padX * 2;
    const availH = targetHeight - padY * 2;
    const fitScale = Math.min(availW / crop.w, availH / crop.h);
    const drawW = crop.w * fitScale;
    const drawH = crop.h * fitScale;
    const offsetX = (targetWidth - drawW) / 2;
    const offsetY = (targetHeight - drawH) / 2;

    outCtx.drawImage(
      scratch,
      crop.x,
      crop.y,
      crop.w,
      crop.h,
      offsetX,
      offsetY,
      drawW,
      drawH
    );

    // Extract OCR / selectable text layer transformed into normalized [0..1] outCanvas coordinates
    const textLines: TextLineBox[] = [];
    try {
      const textContent = await page.getTextContent();
      const rawSpans: TextLineBox[] = [];
      for (const item of textContent.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const tx = pdfjsLib.Util.transform(vp.transform, item.transform);
        const fontH = Math.hypot(tx[2], tx[3]) || (item.height || 10) * scratchScale;
        const spanW = (item.width || item.str.length * 5) * scratchScale;
        const sx = tx[4];
        const sy = tx[5] - fontH;

        const nx = (offsetX + (sx - crop.x) * fitScale) / targetWidth;
        const ny = (offsetY + (sy - crop.y) * fitScale) / targetHeight;
        const nw = (spanW * fitScale) / targetWidth;
        const nh = (fontH * fitScale) / targetHeight;

        if (nw > 0.002 && nh > 0.002 && nx < 1 && ny < 1 && nx + nw > 0 && ny + nh > 0) {
          rawSpans.push({
            x: Math.max(0, nx),
            y: Math.max(0, ny),
            width: Math.min(1 - Math.max(0, nx), nw),
            height: Math.min(0.08, Math.max(0.01, nh)),
            text: item.str,
          });
        }
      }

      // Merge spans on the same horizontal text line
      rawSpans.sort((a, b) => a.y - b.y || a.x - b.x);
      for (const sp of rawSpans) {
        const prev = textLines[textLines.length - 1];
        if (prev && Math.abs(prev.y - sp.y) < Math.max(prev.height, sp.height) * 0.55) {
          const minX = Math.min(prev.x, sp.x);
          const maxX = Math.max(prev.x + prev.width, sp.x + sp.width);
          prev.x = minX;
          prev.width = maxX - minX;
          prev.height = Math.max(prev.height, sp.height);
          prev.text = `${prev.text} ${sp.text}`;
        } else {
          textLines.push({ ...sp });
        }
      }
    } catch {
      // Non-OCR PDFs simply have empty textLines -> freehand marker fallback
    }

    const entry: CachedPdfPage = { canvas: outCanvas, textLines };
    if (this.cache.size > 18) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(pageNum, entry);
    return entry;
  }

  async renderPage(
    pageNum: number,
    targetWidth = 1024,
    targetHeight = 1440
  ): Promise<HTMLCanvasElement | null> {
    const res = await this.renderPageWithText(pageNum, targetWidth, targetHeight);
    return res ? res.canvas : null;
  }

  getCachedTextLines(pageNum: number): TextLineBox[] {
    return this.cache.get(pageNum)?.textLines ?? [];
  }

  destroy(): void {
    this.cache.clear();
    this.doc?.destroy();
    this.doc = null;
  }
}
