import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export class PdfPageProvider {
  private doc: pdfjsLib.PDFDocumentProxy | null = null;
  private cache = new Map<number, HTMLCanvasElement>();

  async load(url: string): Promise<number> {
    const task = pdfjsLib.getDocument(url);
    this.doc = await task.promise;
    return this.doc.numPages;
  }

  async renderPage(
    pageNum: number,
    targetWidth = 768,
    targetHeight = 1080
  ): Promise<HTMLCanvasElement | null> {
    if (!this.doc || pageNum < 1 || pageNum > this.doc.numPages) return null;
    const cached = this.cache.get(pageNum);
    if (cached) return cached;

    const page = await this.doc.getPage(pageNum);
    const baseVp = page.getViewport({ scale: 1 });
    const scale = Math.min(targetWidth / baseVp.width, targetHeight / baseVp.height);
    const vp = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);

    const offsetX = (targetWidth - vp.width) / 2;
    const offsetY = (targetHeight - vp.height) / 2;
    ctx.save();
    ctx.translate(offsetX, offsetY);
    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
    ctx.restore();

    // Keep cache bounded
    if (this.cache.size > 16) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(pageNum, canvas);
    return canvas;
  }

  destroy(): void {
    this.cache.clear();
    this.doc?.destroy();
    this.doc = null;
  }
}
