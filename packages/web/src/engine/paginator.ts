import type { Chapter, FontFamily } from '@localpaper/shared';

export interface RenderedLine {
  text: string;
  x: number;
  y: number;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  isCode?: boolean;
  isQuote?: boolean;
  isDivider?: boolean;
}

export interface PaginatedPage {
  pageNumber: number;
  chapterId: string;
  chapterTitle: string;
  lines: RenderedLine[];
}

export interface PaginateOptions {
  pageWidth: number;
  pageHeight: number;
  fontSize: number;
  fontFamily: FontFamily;
  measureText?: (text: string, fontSize: number, bold?: boolean, mono?: boolean) => number;
}

export function resolveCssFontFamily(family: FontFamily): string {
  switch (family) {
    case 'garamond':
      return '"Cormorant Garamond", Garamond, "Baskerville", "Times New Roman", Georgia, serif';
    case 'sans':
      return '"Inter", system-ui, -apple-system, "Segoe UI", "DejaVu Sans", sans-serif';
    case 'mono':
      return '"JetBrains Mono", "DejaVu Sans Mono", ui-monospace, monospace';
    case 'serif':
    default:
      return '"Crimson Pro", "Palatino Linotype", "Book Antiqua", Palatino, "DejaVu Serif", Georgia, serif';
  }
}

function defaultMeasure(text: string, fontSize: number): number {
  return text.length * fontSize * 0.52;
}

function wrapText(
  text: string,
  maxWidth: number,
  fontSize: number,
  measure: (t: string, fs: number) => number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (measure(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

export function paginateChapters(
  chapters: Chapter[],
  options: PaginateOptions
): PaginatedPage[] {
  const { pageWidth, pageHeight, fontSize } = options;
  const measure = options.measureText ?? defaultMeasure;

  const marginX = Math.round(pageWidth * 0.11);
  const marginTop = Math.round(pageHeight * 0.095);
  const marginBottom = Math.round(pageHeight * 0.09);
  const contentWidth = pageWidth - marginX * 2;
  const maxY = pageHeight - marginBottom;

  // Scale fontSize proportionally to 768px reference width
  const scaledFont = (fontSize / 17) * (pageWidth / 34);
  const lineHeight = scaledFont * 1.56;

  const pages: PaginatedPage[] = [];
  let currentLines: RenderedLine[] = [];
  let currentChapterId = chapters[0]?.id ?? 'ch-1';
  let currentChapterTitle = chapters[0]?.title ?? '';
  let y = marginTop;

  const flushPage = () => {
    pages.push({
      pageNumber: pages.length + 1,
      chapterId: currentChapterId,
      chapterTitle: currentChapterTitle,
      lines: currentLines,
    });
    currentLines = [];
    y = marginTop;
  };

  for (let cIdx = 0; cIdx < chapters.length; cIdx++) {
    const chapter = chapters[cIdx];
    if (cIdx > 0 && currentLines.length > 0) {
      flushPage();
    }
    currentChapterId = chapter.id;
    currentChapterTitle = chapter.title;
    if (cIdx > 0) {
      y = marginTop + scaledFont * 1.2;
    }

    for (const block of chapter.blocks) {
      if (block.type === 'divider') {
        if (y + lineHeight > maxY) flushPage();
        currentLines.push({
          text: '',
          x: marginX,
          y: y + lineHeight * 0.4,
          fontSize: scaledFont,
          fontWeight: 'normal',
          fontStyle: 'normal',
          isDivider: true,
        });
        y += lineHeight * 1.2;
        continue;
      }

      if (block.type === 'heading') {
        const hSize =
          block.level === 1
            ? scaledFont * 1.65
            : block.level === 2
              ? scaledFont * 1.35
              : scaledFont * 1.15;
        const hLineHeight = hSize * 1.35;
        if (currentLines.length > 0) y += scaledFont * 0.8;
        const wrapped = wrapText(block.text, contentWidth, hSize, (t, fs) =>
          measure(t, fs, true, false)
        );
        if (y + wrapped.length * hLineHeight > maxY && currentLines.length > 0) {
          flushPage();
        }
        for (const line of wrapped) {
          currentLines.push({
            text: line,
            x: marginX,
            y,
            fontSize: hSize,
            fontWeight: 'bold',
            fontStyle: 'normal',
          });
          y += hLineHeight;
        }
        y += scaledFont * 0.6;
        continue;
      }

      if (block.type === 'blockquote') {
        const qWidth = contentWidth - scaledFont * 2.2;
        const qSize = scaledFont * 0.96;
        const qLH = qSize * 1.5;
        const wrapped = wrapText(block.text, qWidth, qSize, (t, fs) =>
          measure(t, fs, false, false)
        );
        y += scaledFont * 0.3;
        for (const line of wrapped) {
          if (y + qLH > maxY) flushPage();
          currentLines.push({
            text: line,
            x: marginX + scaledFont * 1.6,
            y,
            fontSize: qSize,
            fontWeight: 'normal',
            fontStyle: 'italic',
            isQuote: true,
          });
          y += qLH;
        }
        y += scaledFont * 0.6;
        continue;
      }

      if (block.type === 'code') {
        const cSize = scaledFont * 0.82;
        const cLH = cSize * 1.45;
        const rawLines = block.text.split('\n');
        y += scaledFont * 0.3;
        for (const rawLine of rawLines) {
          if (y + cLH > maxY) flushPage();
          currentLines.push({
            text: rawLine,
            x: marginX + scaledFont * 0.8,
            y,
            fontSize: cSize,
            fontWeight: 'normal',
            fontStyle: 'normal',
            isCode: true,
          });
          y += cLH;
        }
        y += scaledFont * 0.6;
        continue;
      }

      // Paragraph
      const wrapped = wrapText(block.text, contentWidth, scaledFont, (t, fs) =>
        measure(t, fs, false, false)
      );
      for (let i = 0; i < wrapped.length; i++) {
        if (y + lineHeight > maxY) flushPage();
        currentLines.push({
          text: wrapped[i],
          x: i === 0 ? marginX + scaledFont * 1.2 : marginX,
          y,
          fontSize: scaledFont,
          fontWeight: 'normal',
          fontStyle: 'normal',
        });
        y += lineHeight;
      }
      y += scaledFont * 0.45;
    }
  }

  if (currentLines.length > 0 || pages.length === 0) {
    flushPage();
  }

  return pages;
}
