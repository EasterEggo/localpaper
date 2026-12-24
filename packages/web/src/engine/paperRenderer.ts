import {
  PAPER_COLOR_PRESETS,
  computeWeightProperties,
  type AnnotationStroke,
  type ReaderSettings,
  type TextLineBox,
} from '@localpaper/shared';
import { resolveCssFontFamily, type PaginatedPage } from './paginator.js';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return {
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255,
  };
}

export function resolvePaperColors(settings: ReaderSettings): {
  paperHex: string;
  inkHex: string;
  isDark: boolean;
} {
  if (settings.paperColor !== 'custom') {
    const preset = PAPER_COLOR_PRESETS[settings.paperColor];
    return {
      paperHex: preset.hex,
      inkHex: preset.inkHex,
      isDark: settings.paperColor === 'night',
    };
  }
  const { r, g, b } = hexToRgb(settings.customPaperHex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const isDark = luminance < 0.45;
  return {
    paperHex: settings.customPaperHex,
    inkHex: isDark ? '#e8e4da' : '#241e18',
    isDark,
  };
}

export function invertPdfPixelForDarkPaper(
  r: number,
  g: number,
  b: number,
  inkR: number,
  inkG: number,
  inkB: number
): [number, number, number] {
  const maxOrig = Math.max(r, g, b);
  const minOrig = Math.min(r, g, b);
  const base = 255 - maxOrig - minOrig;
  const invR = base + r;
  const invG = base + g;
  const invB = base + b;
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return [
    clamp((invR * inkR) / 255),
    clamp((invG * inkG) / 255),
    clamp((invB * inkB) / 255),
  ];
}

const invertedPdfCache = new WeakMap<HTMLCanvasElement, Map<string, HTMLCanvasElement>>();

function getInvertedPdfCanvas(
  source: HTMLCanvasElement,
  inkHex: string
): HTMLCanvasElement {
  let byInk = invertedPdfCache.get(source);
  const cached = byInk?.get(inkHex);
  if (cached) return cached;

  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = source.height;
  const ctx = out.getContext('2d');
  if (!ctx || out.width === 0 || out.height === 0) {
    return source;
  }
  ctx.drawImage(source, 0, 0);
  const img = ctx.getImageData(0, 0, out.width, out.height);
  const data = img.data;
  const ink = hexToRgb(inkHex);

  for (let i = 0; i < data.length; i += 4) {
    const [nr, ng, nb] = invertPdfPixelForDarkPaper(
      data[i],
      data[i + 1],
      data[i + 2],
      ink.r,
      ink.g,
      ink.b
    );
    data[i] = nr;
    data[i + 1] = ng;
    data[i + 2] = nb;
  }
  ctx.putImageData(img, 0, 0);

  if (!byInk) {
    byInk = new Map<string, HTMLCanvasElement>();
    invertedPdfCache.set(source, byInk);
  }
  if (byInk.size >= 6) {
    const oldest = byInk.keys().next().value;
    if (oldest) byInk.delete(oldest);
  }
  byInk.set(inkHex, out);
  return out;
}

export interface RenderPageOptions {
  side: 'left' | 'right';
  pageNumber: number;
  totalPages: number;
  settings: ReaderSettings;
  reflowablePage?: PaginatedPage;
  reverseReflowablePage?: PaginatedPage;
  fixedContentCanvas?: HTMLCanvasElement | HTMLImageElement | null;
  reverseFixedCanvas?: HTMLCanvasElement | HTMLImageElement | null;
  fixedContentKind?: 'pdf' | 'image';
  strokes: AnnotationStroke[];
  bookTitle?: string;
}

function drawReflowableContent(
  ctx: CanvasRenderingContext2D,
  page: PaginatedPage,
  width: number,
  height: number,
  settings: ReaderSettings,
  inkHex: string,
  bookTitle?: string,
  opacityMultiplier = 1
) {
  const family = resolveCssFontFamily(settings.fontFamily);
  const ageFade = (1 - (settings.paperAge / 100) * 0.22) * opacityMultiplier;
  ctx.save();
  ctx.fillStyle = inkHex;
  ctx.globalAlpha = ageFade;
  ctx.textBaseline = 'top';

  // Running header
  const headerSize = Math.round(width / 56);
  ctx.font = `italic ${headerSize}px ${family}`;
  ctx.globalAlpha = ageFade * 0.5;
  const headerText = page.chapterTitle || bookTitle || '';
  if (headerText) {
    ctx.fillText(headerText.slice(0, 48), Math.round(width * 0.11), Math.round(height * 0.042));
  }

  ctx.globalAlpha = ageFade;
  for (const line of page.lines) {
    if (line.isDivider) {
      ctx.save();
      ctx.strokeStyle = inkHex;
      ctx.globalAlpha = ageFade * 0.35;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(width * 0.32, line.y);
      ctx.lineTo(width * 0.68, line.y);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    const lineFamily = line.isCode ? '"JetBrains Mono", monospace' : family;
    ctx.font = `${line.fontStyle} ${line.fontWeight} ${line.fontSize}px ${lineFamily}`;

    if (line.isQuote) {
      ctx.save();
      ctx.strokeStyle = inkHex;
      ctx.globalAlpha = ageFade * 0.35;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(line.x - 14, line.y);
      ctx.lineTo(line.x - 14, line.y + line.fontSize * 1.3);
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillText(line.text, line.x, line.y);
  }

  // Page number footer
  ctx.font = `${Math.round(width / 52)}px ${family}`;
  ctx.globalAlpha = ageFade * 0.6;
  const numStr = String(page.pageNumber);
  const numW = ctx.measureText(numStr).width;
  ctx.fillText(numStr, (width - numW) / 2, height - Math.round(height * 0.055));
  ctx.restore();
}

export function drawAnnotationStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: AnnotationStroke[],
  width: number,
  height: number,
  isDark = false
) {
  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    ctx.save();
    ctx.lineCap = stroke.tool === 'marker' ? 'butt' : 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;

    if (stroke.tool === 'marker') {
      ctx.globalCompositeOperation = isDark ? 'screen' : 'multiply';
      ctx.globalAlpha = isDark ? stroke.opacity * 0.65 : stroke.opacity;
      ctx.lineWidth = (stroke.width / 768) * width;
    } else if (stroke.tool === 'pencil') {
      ctx.globalAlpha = stroke.opacity * 0.85;
      ctx.lineWidth = (stroke.width / 768) * width;
    } else {
      // pen
      ctx.globalAlpha = stroke.opacity;
      ctx.lineWidth = (stroke.width / 768) * width;
    }

    if (stroke.points.length === 1) {
      const pt = stroke.points[0];
      ctx.beginPath();
      ctx.arc(pt.x * width, pt.y * height, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      continue;
    }

    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x * width, stroke.points[0].y * height);
    for (let i = 1; i < stroke.points.length - 1; i++) {
      const p0 = stroke.points[i];
      const p1 = stroke.points[i + 1];
      const midX = ((p0.x + p1.x) / 2) * width;
      const midY = ((p0.y + p1.y) / 2) * height;
      ctx.quadraticCurveTo(p0.x * width, p0.y * height, midX, midY);
    }
    const last = stroke.points[stroke.points.length - 1];
    ctx.lineTo(last.x * width, last.y * height);
    ctx.stroke();

    // Graphite texture pass for pencil
    if (stroke.tool === 'pencil') {
      const rng = mulberry32(stroke.id.length * 1337 + stroke.points.length);
      ctx.globalAlpha = stroke.opacity * 0.32;
      const grainRadius = Math.max(0.7, ctx.lineWidth * 0.35);
      for (let i = 0; i < stroke.points.length; i += 2) {
        const pt = stroke.points[i];
        const jx = (rng() - 0.5) * ctx.lineWidth * 1.1;
        const jy = (rng() - 0.5) * ctx.lineWidth * 1.1;
        ctx.fillRect(pt.x * width + jx, pt.y * height + jy, grainRadius, grainRadius);
      }
    }

    ctx.restore();
  }
}

/**
 * Extracts normalized [0..1] text line bounding boxes from a reflowable PaginatedPage
 * so the Marker tool can snap cleanly onto text lines.
 */
export function extractReflowableTextLines(
  page: PaginatedPage | undefined,
  pageWidth: number,
  pageHeight: number
): TextLineBox[] {
  if (!page) return [];
  const boxes: TextLineBox[] = [];
  for (const line of page.lines) {
    if (line.isDivider || !line.text.trim()) continue;
    const estWidth = Math.min(pageWidth - line.x - pageWidth * 0.08, line.text.length * line.fontSize * 0.52);
    boxes.push({
      x: line.x / pageWidth,
      y: line.y / pageHeight,
      width: Math.max(0.02, estWidth / pageWidth),
      height: (line.fontSize * 1.18) / pageHeight,
      text: line.text,
    });
  }
  return boxes;
}

// Reusable cached paper background canvases keyed by visual settings (eliminates per-turn stutter!)
const paperBgCache = new Map<string, HTMLCanvasElement>();

function getCachedPaperBackground(
  side: 'left' | 'right',
  width: number,
  height: number,
  settings: ReaderSettings
): HTMLCanvasElement {
  const key = `${side}|${width}x${height}|${settings.paperColor}|${settings.customPaperHex}|${settings.paperAge}|${settings.paperWear}`;
  const existing = paperBgCache.get(key);
  if (existing) return existing;

  const bg = document.createElement('canvas');
  bg.width = width;
  bg.height = height;
  const ctx = bg.getContext('2d');
  if (!ctx) return bg;

  const { paperHex, isDark } = resolvePaperColors(settings);
  const rng = mulberry32(side === 'left' ? 7919 : 15485);

  // 1. Base paper fill
  ctx.fillStyle = paperHex;
  ctx.fillRect(0, 0, width, height);

  // 2. Subtle paper fiber & grain
  const grainAmount = 0.08 + (settings.paperWear / 100) * 0.25;
  const speckCount = Math.floor(550 + (settings.paperWear / 100) * 1400);
  for (let i = 0; i < speckCount; i++) {
    const x = rng() * width;
    const y = rng() * height;
    const w = 1 + rng() * 2.5;
    const h = 1 + rng() * 1.5;
    ctx.fillStyle =
      rng() > 0.5
        ? `rgba(${isDark ? '255,255,255' : '90,65,35'}, ${grainAmount * 0.18})`
        : `rgba(${isDark ? '0,0,0' : '255,250,240'}, ${grainAmount * 0.22})`;
    ctx.fillRect(x, y, w, h);
  }

  // 3. Aging layer: warm edge yellowing & foxing spots
  if (settings.paperAge > 0) {
    const age = settings.paperAge / 100;
    const edgeGrad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      width * 0.28,
      width * 0.5,
      height * 0.5,
      width * 0.78
    );
    edgeGrad.addColorStop(0, 'rgba(180, 130, 60, 0)');
    edgeGrad.addColorStop(1, `rgba(150, 96, 32, ${age * 0.38})`);
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, width, height);

    const foxCount = Math.floor(age * 42);
    for (let i = 0; i < foxCount; i++) {
      const fx = rng() * width;
      const fy = rng() * height;
      const fr = 1.5 + rng() * (4 + age * 8);
      const fg = ctx.createRadialGradient(fx, fy, 0, fx, fy, fr);
      fg.addColorStop(0, `rgba(138, 84, 34, ${age * 0.22 * rng()})`);
      fg.addColorStop(1, 'rgba(138, 84, 34, 0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(fx, fy, fr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4. Wear layer: creases & fore-edge softening
  if (settings.paperWear > 0) {
    const wear = settings.paperWear / 100;
    if (wear > 0.25) {
      ctx.save();
      ctx.strokeStyle = `rgba(90, 68, 42, ${wear * 0.14})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const cx = side === 'right' ? width * 0.78 : width * 0.22;
      ctx.moveTo(cx, height * 0.84);
      ctx.lineTo(side === 'right' ? width : 0, height * 0.72);
      ctx.stroke();
      ctx.restore();
    }
    const edgeX = side === 'right' ? width : 0;
    const edgeGrad = ctx.createLinearGradient(
      edgeX,
      0,
      side === 'right' ? width - 28 : 28,
      0
    );
    edgeGrad.addColorStop(0, `rgba(70, 50, 28, ${wear * 0.24})`);
    edgeGrad.addColorStop(1, 'rgba(70, 50, 28, 0)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, width, height);
  }

  // 5. Spine gutter shadow
  const gutterWidth = Math.round(width * 0.1);
  const gutterGrad =
    side === 'right'
      ? ctx.createLinearGradient(0, 0, gutterWidth, 0)
      : ctx.createLinearGradient(width, 0, width - gutterWidth, 0);
  gutterGrad.addColorStop(0, 'rgba(20, 12, 5, 0.34)');
  gutterGrad.addColorStop(0.45, 'rgba(20, 12, 5, 0.1)');
  gutterGrad.addColorStop(1, 'rgba(20, 12, 5, 0)');
  ctx.fillStyle = gutterGrad;
  ctx.fillRect(side === 'right' ? 0 : width - gutterWidth, 0, gutterWidth, height);

  if (paperBgCache.size > 12) {
    const oldest = paperBgCache.keys().next().value;
    if (oldest) paperBgCache.delete(oldest);
  }
  paperBgCache.set(key, bg);
  return bg;
}

export function renderBasePageToCanvas(
  canvas: HTMLCanvasElement,
  options: Omit<RenderPageOptions, 'strokes'>
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  const { settings, side } = options;
  const { inkHex, isDark } = resolvePaperColors(settings);
  const weightProps = computeWeightProperties(settings.paperWeight);

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';

  // 1. Instant cached paper background (base color + grain + age + foxing + wear + gutter)
  const bg = getCachedPaperBackground(side, width, height, settings);
  ctx.drawImage(bg, 0, 0);

  // 2. Show-through (reverse side of the sheet mirrored at low opacity based on GSM)
  if (weightProps.showThroughOpacity > 0.005) {
    ctx.save();
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    if (options.reverseReflowablePage) {
      drawReflowableContent(
        ctx,
        options.reverseReflowablePage,
        width,
        height,
        settings,
        inkHex,
        options.bookTitle,
        weightProps.showThroughOpacity
      );
    } else if (options.reverseFixedCanvas) {
      const revKind =
        options.fixedContentKind ??
        (typeof HTMLCanvasElement !== 'undefined' &&
        options.reverseFixedCanvas instanceof HTMLCanvasElement
          ? 'pdf'
          : 'image');
      if (
        isDark &&
        revKind === 'pdf' &&
        typeof HTMLCanvasElement !== 'undefined' &&
        options.reverseFixedCanvas instanceof HTMLCanvasElement
      ) {
        const invertedRev = getInvertedPdfCanvas(options.reverseFixedCanvas, inkHex);
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = weightProps.showThroughOpacity * 0.7;
        ctx.drawImage(invertedRev, 0, 0, width, height);
      } else {
        ctx.globalAlpha = weightProps.showThroughOpacity;
        ctx.drawImage(options.reverseFixedCanvas, 0, 0, width, height);
      }
    }
    ctx.restore();
  }

  // 3. Primary page content
  if (options.fixedContentCanvas) {
    const kind =
      options.fixedContentKind ??
      (typeof HTMLCanvasElement !== 'undefined' &&
      options.fixedContentCanvas instanceof HTMLCanvasElement
        ? 'pdf'
        : 'image');
    const ageAlpha = 1 - (settings.paperAge / 100) * 0.14;
    ctx.save();
    if (!isDark) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = ageAlpha;
      ctx.drawImage(options.fixedContentCanvas, 0, 0, width, height);
    } else if (
      kind === 'pdf' &&
      typeof HTMLCanvasElement !== 'undefined' &&
      options.fixedContentCanvas instanceof HTMLCanvasElement
    ) {
      const inverted = getInvertedPdfCanvas(options.fixedContentCanvas, inkHex);
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = ageAlpha;
      ctx.drawImage(inverted, 0, 0, width, height);
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.9 * ageAlpha;
      ctx.drawImage(options.fixedContentCanvas, 0, 0, width, height);
    }
    ctx.restore();
  } else if (options.reflowablePage) {
    drawReflowableContent(
      ctx,
      options.reflowablePage,
      width,
      height,
      settings,
      inkHex,
      options.bookTitle
    );
  }

  ctx.restore();
}

export function compositePageWithAnnotations(
  targetCanvas: HTMLCanvasElement,
  baseCanvas: HTMLCanvasElement,
  strokes: AnnotationStroke[],
  isDark = false
): void {
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(baseCanvas, 0, 0);
  drawAnnotationStrokes(ctx, strokes, targetCanvas.width, targetCanvas.height, isDark);
  ctx.restore();
}

export function renderPageToCanvas(
  canvas: HTMLCanvasElement,
  options: RenderPageOptions
): void {
  renderBasePageToCanvas(canvas, options);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { isDark } = resolvePaperColors(options.settings);
  drawAnnotationStrokes(ctx, options.strokes, canvas.width, canvas.height, isDark);
}
