import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import * as cheerio from 'cheerio';
import { marked } from 'marked';
import mammoth from 'mammoth';
import { PDFDocument } from 'pdf-lib';
import {
  detectFormatFromFilename,
  type BookFormat,
  type Chapter,
  type ContentBlock,
  type LayoutType,
} from '@localpaper/shared';

const execFileAsync = promisify(execFile);

export class UnsupportedFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedFormatError';
  }
}

export interface ParsedCbzPage {
  name: string;
  mimeType: string;
  data: Buffer;
}

export interface ParsedBookResult {
  title: string;
  author: string;
  format: BookFormat;
  layoutType: LayoutType;
  pageCount: number;
  chapters: Chapter[];
  coverImage?: { data: Buffer; mimeType: string };
  cbzPages?: ParsedCbzPage[];
}

export interface ParseOptions {
  calibreBin?: string;
}

function titleFromFilename(filename: string): string {
  const base = path.basename(filename, path.extname(filename));
  return base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled Book';
}

function decodeUriSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function isMachineTitle(raw: string | undefined): boolean {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return true;
  if (/^(unknown|untitled)$/i.test(trimmed)) return true;
  if (/\.(x?html?|xml)$/i.test(trimmed)) return true;
  if (/^[a-z0-9]+_[a-z0-9_-]+$/i.test(trimmed)) return true;
  if (
    /^(ebook|part|ch|chap|sec|section|page|file|index|split|calibre|toc|html|xhtml)[_-]?\d+([_-][a-z0-9]+)*$/i.test(
      trimmed
    )
  ) {
    return true;
  }
  return false;
}

function estimatePageCount(chapters: Chapter[]): number {
  const totalChars = chapters.reduce(
    (sum, ch) =>
      sum +
      ch.blocks.reduce((bSum, b) => bSum + ('text' in b ? b.text.length : 40), 0),
    0
  );
  return Math.max(1, Math.ceil(totalChars / 1600));
}

function htmlToBlocks(html: string): { title?: string; blocks: ContentBlock[] } {
  const $ = cheerio.load(html);
  const docTitle = $('title').first().text().trim() || undefined;
  const blocks: ContentBlock[] = [];
  const selector = 'h1, h2, h3, h4, h5, h6, p, blockquote, pre, hr, li';
  const nodes = $('body').length ? $('body').find(selector) : $(selector);

  nodes.each((_, el) => {
    const tag = el.tagName?.toLowerCase();
    if (!tag) return;
    // Skip nested p inside blockquote
    if (tag === 'p' && $(el).parents('blockquote').length > 0) return;

    if (tag === 'hr') {
      blocks.push({ type: 'divider' });
      return;
    }

    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (!text) return;

    if (/^h[1-6]$/.test(tag)) {
      blocks.push({ type: 'heading', level: Number(tag[1]), text });
    } else if (tag === 'blockquote') {
      blocks.push({ type: 'blockquote', text });
    } else if (tag === 'pre') {
      blocks.push({ type: 'code', text: $(el).text().trim() });
    } else if (tag === 'li') {
      blocks.push({ type: 'paragraph', text: `• ${text}` });
    } else {
      blocks.push({ type: 'paragraph', text });
    }
  });

  if (blocks.length === 0) {
    const fallbackText = ($('body').length ? $('body').text() : $.text())
      .replace(/\s+/g, ' ')
      .trim();
    if (fallbackText) {
      blocks.push({ type: 'paragraph', text: fallbackText });
    }
  }

  return { title: docTitle, blocks };
}

function parseTxt(buffer: Buffer, filename: string): ParsedBookResult {
  const raw = buffer.toString('utf-8').replace(/\r\n/g, '\n');
  const paragraphs = raw
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chapterHeadingRe =
    /^(chapter|cap[ií]tulo|chapitre|kapitel|part|parte|book|livro|libro|section|se[cç][aã]o|prologue|pr[oó]logo|epilogue|ep[ií]logo|[IVXLCDM]+\.\s+\S)\b.*$/i;
  const chapters: Chapter[] = [];
  let current: Chapter = { id: 'ch-1', title: titleFromFilename(filename), blocks: [] };

  for (const para of paragraphs) {
    const firstLine = para.split('\n')[0].trim();
    if (para.length < 120 && chapterHeadingRe.test(firstLine)) {
      if (current.blocks.length > 0) {
        chapters.push(current);
      }
      current = {
        id: `ch-${chapters.length + 1}`,
        title: firstLine,
        blocks: [{ type: 'heading', level: 1, text: firstLine }],
      };
      const rest = para.slice(firstLine.length).trim();
      if (rest) {
        current.blocks.push({ type: 'paragraph', text: rest.replace(/\n+/g, ' ') });
      }
    } else {
      current.blocks.push({ type: 'paragraph', text: para.replace(/\n+/g, ' ') });
    }
  }
  if (current.blocks.length > 0 || chapters.length === 0) {
    chapters.push(current);
  }

  return {
    title: titleFromFilename(filename),
    author: '',
    format: 'txt',
    layoutType: 'reflowable',
    pageCount: estimatePageCount(chapters),
    chapters,
  };
}

function parseMarkdown(buffer: Buffer, filename: string): ParsedBookResult {
  const raw = buffer.toString('utf-8');
  const tokens = marked.lexer(raw);
  const chapters: Chapter[] = [];
  let title = titleFromFilename(filename);
  let foundTitle = false;
  let current: Chapter = { id: 'ch-1', title, blocks: [] };

  for (const token of tokens) {
    if (token.type === 'heading') {
      const text = token.text.trim();
      if (token.depth === 1 && !foundTitle) {
        title = text;
        foundTitle = true;
      }
      if (token.depth <= 2 && current.blocks.length > 0) {
        chapters.push(current);
        current = { id: `ch-${chapters.length + 1}`, title: text, blocks: [] };
      } else if (current.blocks.length === 0) {
        current.title = text;
      }
      current.blocks.push({ type: 'heading', level: token.depth, text });
    } else if (token.type === 'paragraph') {
      current.blocks.push({ type: 'paragraph', text: token.text.trim() });
    } else if (token.type === 'blockquote') {
      current.blocks.push({ type: 'blockquote', text: token.text.trim() });
    } else if (token.type === 'code') {
      current.blocks.push({ type: 'code', text: token.text });
    } else if (token.type === 'hr') {
      current.blocks.push({ type: 'divider' });
    } else if (token.type === 'list') {
      for (const item of token.items) {
        current.blocks.push({ type: 'paragraph', text: `• ${item.text.trim()}` });
      }
    }
  }
  if (current.blocks.length > 0 || chapters.length === 0) {
    chapters.push(current);
  }

  return {
    title,
    author: '',
    format: 'md',
    layoutType: 'reflowable',
    pageCount: estimatePageCount(chapters),
    chapters,
  };
}

function parseHtml(buffer: Buffer, filename: string): ParsedBookResult {
  const { title, blocks } = htmlToBlocks(buffer.toString('utf-8'));
  const resolvedTitle = title || titleFromFilename(filename);
  const chapters: Chapter[] = [{ id: 'ch-1', title: resolvedTitle, blocks }];
  return {
    title: resolvedTitle,
    author: '',
    format: 'html',
    layoutType: 'reflowable',
    pageCount: estimatePageCount(chapters),
    chapters,
  };
}

async function parseEpub(buffer: Buffer, filename: string): Promise<ParsedBookResult> {
  const zip = await JSZip.loadAsync(buffer);
  const containerFile = zip.file('META-INF/container.xml');
  if (!containerFile) {
    throw new UnsupportedFormatError('Invalid EPUB: missing META-INF/container.xml');
  }
  const containerXml = await containerFile.async('string');
  const $container = cheerio.load(containerXml, { xmlMode: true });
  const opfPath = $container('rootfile').attr('full-path');
  if (!opfPath) {
    throw new UnsupportedFormatError('Invalid EPUB: missing rootfile full-path');
  }

  const opfFile = zip.file(opfPath);
  if (!opfFile) {
    throw new UnsupportedFormatError(`Invalid EPUB: missing OPF at ${opfPath}`);
  }
  const opfXml = await opfFile.async('string');
  const $opf = cheerio.load(opfXml, { xmlMode: true });
  const opfDir = path.posix.dirname(opfPath);

  const zipFilesByLower = new Map<string, JSZip.JSZipObject>();
  for (const [key, obj] of Object.entries(zip.files)) {
    zipFilesByLower.set(path.posix.normalize(key).toLowerCase(), obj);
  }
  const findZipFile = (p: string): JSZip.JSZipObject | null => {
    const norm = path.posix.normalize(p).replace(/^\.\//, '');
    return zip.file(norm) ?? zipFilesByLower.get(norm.toLowerCase()) ?? null;
  };

  const resolveHref = (href: string) => {
    const clean = decodeUriSafe(href.split('#')[0]).replace(/^(?:\.\/)+|^\/+/, '');
    return path.posix
      .normalize(opfDir === '.' ? clean : path.posix.join(opfDir, clean))
      .replace(/^(?:\.\/)+|^\/+/, '');
  };

  const title =
    $opf('dc\\:title, title').first().text().trim() || titleFromFilename(filename);
  const author = $opf('dc\\:creator, creator').first().text().trim() || '';

  const manifest = new Map<string, { href: string; mediaType: string; properties: string }>();
  $opf('*').each((_, el) => {
    if (el.type !== 'tag') return;
    const localName = (el.tagName || '').split(':').pop()?.toLowerCase();
    if (localName !== 'item') return;
    const id = $opf(el).attr('id');
    const href = $opf(el).attr('href');
    const mediaType = $opf(el).attr('media-type') || '';
    const properties = $opf(el).attr('properties') || '';
    if (id && href) {
      manifest.set(id, { href, mediaType, properties });
    }
  });

  // Build hierarchical TOC lookup from EPUB3 nav (preferred) or EPUB2 toc.ncx fallback
  interface TocEntry {
    file: string;
    anchor?: string;
    label: string;
    depth: number;
  }

  const tocEntries: TocEntry[] = [];
  const tocByFile = new Map<string, TocEntry[]>();
  const tocByBasename = new Map<string, TocEntry[]>();
  const tocByAnchor = new Map<string, TocEntry>();
  const seenTocKeys = new Set<string>();

  const registerTocEntry = (
    baseDir: string,
    rawHref: string | undefined,
    rawLabel: string,
    depth: number
  ) => {
    const label = rawLabel.replace(/\s+/g, ' ').trim();
    if (!rawHref || !label) return;
    const [filePart, fragPart] = rawHref.split('#');
    const decodedFile = decodeUriSafe(filePart || '').replace(/^(?:\.\/)+|^\/+/, '');
    if (!decodedFile) return;
    const fullFile = (
      baseDir === '.'
        ? path.posix.normalize(decodedFile)
        : path.posix.normalize(path.posix.join(baseDir, decodedFile))
    )
      .replace(/^(?:\.\/)+|^\/+/, '')
      .toLowerCase();
    const anchor = fragPart ? decodeUriSafe(fragPart) : undefined;
    const dedupeKey = `${fullFile}#${anchor ?? ''}::${label}`;
    if (seenTocKeys.has(dedupeKey)) return;
    seenTocKeys.add(dedupeKey);

    const entry: TocEntry = {
      file: fullFile,
      anchor,
      label,
      depth: Math.max(0, Math.min(6, depth)),
    };
    tocEntries.push(entry);

    const list = tocByFile.get(fullFile) ?? [];
    list.push(entry);
    tocByFile.set(fullFile, list);

    const baseName = path.posix.basename(fullFile);
    const baseList = tocByBasename.get(baseName) ?? [];
    baseList.push(entry);
    tocByBasename.set(baseName, baseList);

    if (anchor) {
      const anchorKey = `${fullFile}#${anchor}`;
      if (!tocByAnchor.has(anchorKey)) {
        tocByAnchor.set(anchorKey, entry);
      }
    }
  };

  // 1) Parse EPUB3 nav (if present) into temporary list
  const navEntries: Array<{ baseDir: string; href: string; label: string; depth: number }> = [];
  let navHref: string | null = null;
  for (const item of manifest.values()) {
    if (item.properties.split(/\s+/).includes('nav')) {
      navHref = resolveHref(item.href);
      const navEntry = findZipFile(navHref);
      if (navEntry) {
        const navHtml = await navEntry.async('string');
        const $nav = cheerio.load(navHtml);
        const navDir = path.posix.dirname(navHref);
        const allNavs = $nav('nav');
        let tocNav = allNavs
          .filter((_, el) => {
            const epubType = ($nav(el).attr('epub:type') || '').toLowerCase();
            const role = ($nav(el).attr('role') || '').toLowerCase();
            return epubType.includes('toc') || role === 'doc-toc';
          })
          .first();
        if (!tocNav.length) {
          tocNav = allNavs.first();
        }
        if (tocNav.length) {
          const walkList = ($list: cheerio.Cheerio<any>, depth: number) => {
            $list.children('li').each((_, li) => {
              const $li = $nav(li);
              const $link = $li
                .find('a[href]')
                .filter((__, a) => $nav(a).closest('li').is(li))
                .first();
              if ($link.length && $link.attr('href')) {
                navEntries.push({
                  baseDir: navDir,
                  href: $link.attr('href')!,
                  label: $link.text(),
                  depth,
                });
              }
              $li.children('ol, ul').each((__, subList) => {
                walkList($nav(subList), depth + 1);
              });
            });
          };
          const rootLists = tocNav.children('ol, ul');
          if (rootLists.length) {
            rootLists.each((_, ol) => walkList($nav(ol), 0));
          } else {
            const firstList = tocNav.find('ol, ul').first();
            if (firstList.length) walkList(firstList, 0);
          }
        }
      }
      break;
    }
  }

  // 2) Parse EPUB2 toc.ncx (if present) into temporary list
  const ncxEntries: Array<{ baseDir: string; href: string; label: string; depth: number }> = [];
  let ncxItem = Array.from(manifest.values()).find(
    (m) => m.mediaType === 'application/x-dtbncx+xml' || m.href.toLowerCase().endsWith('.ncx')
  );
  if (!ncxItem) {
    const tocId = $opf('spine').attr('toc');
    if (tocId) ncxItem = manifest.get(tocId);
  }
  if (ncxItem) {
    const ncxFull = resolveHref(ncxItem.href);
    const ncxEntry = findZipFile(ncxFull);
    if (ncxEntry) {
      const ncxXml = await ncxEntry.async('string');
      const $ncx = cheerio.load(ncxXml, { xmlMode: true });
      const ncxDir = path.posix.dirname(ncxFull);
      const navMaps = $ncx('*').filter((_, el) => {
        if (el.type !== 'tag') return false;
        return (el.tagName || '').split(':').pop()?.toLowerCase() === 'navmap';
      });
      const walkNavPoints = (containerEl: any, depth: number) => {
        $ncx(containerEl)
          .children()
          .each((_, child) => {
            if (child.type !== 'tag') return;
            const local = (child.tagName || '').split(':').pop()?.toLowerCase();
            if (local !== 'navpoint') return;
            let label = '';
            let src: string | undefined;
            $ncx(child)
              .children()
              .each((__, sub) => {
                if (sub.type !== 'tag') return;
                const sLocal = (sub.tagName || '').split(':').pop()?.toLowerCase();
                if (sLocal === 'navlabel') label = $ncx(sub).text();
                if (sLocal === 'content') src = $ncx(sub).attr('src');
              });
            if (src) {
              ncxEntries.push({ baseDir: ncxDir, href: src, label, depth });
            }
            walkNavPoints(child, depth + 1);
          });
      };
      if (navMaps.length) {
        navMaps.each((_, nm) => walkNavPoints(nm, 0));
      }
    }
  }

  // Pick whichever TOC source is richer (e.g. a 1-entry nav must not shadow a full toc.ncx)
  const chosenToc = ncxEntries.length > navEntries.length ? ncxEntries : navEntries;
  for (const e of chosenToc) {
    registerTocEntry(e.baseDir, e.href, e.label, e.depth);
  }

  // Extract cover image if declared
  let coverImage: { data: Buffer; mimeType: string } | undefined;
  const coverMetaId = $opf('meta[name="cover"]').attr('content');
  let coverItem = coverMetaId ? manifest.get(coverMetaId) : undefined;
  if (!coverItem) {
    for (const item of manifest.values()) {
      if (
        item.properties.includes('cover-image') ||
        (/cover/i.test(item.href) && item.mediaType.startsWith('image/'))
      ) {
        coverItem = item;
        break;
      }
    }
  }
  if (coverItem) {
    const coverFile = findZipFile(resolveHref(coverItem.href));
    if (coverFile) {
      coverImage = {
        data: await coverFile.async('nodebuffer'),
        mimeType: coverItem.mediaType || 'image/jpeg',
      };
    }
  }

  const chapters: Chapter[] = [];
  const spineIds: string[] = [];
  $opf('*').each((_, el) => {
    if (el.type !== 'tag') return;
    const localName = (el.tagName || '').split(':').pop()?.toLowerCase();
    if (localName !== 'itemref') return;
    const idref = $opf(el).attr('idref');
    if (idref) spineIds.push(idref);
  });

  for (let i = 0; i < spineIds.length; i++) {
    const item = manifest.get(spineIds[i]);
    if (!item) continue;
    const resolvedPath = resolveHref(item.href);
    const resolvedLower = resolvedPath.toLowerCase();
    if (navHref && resolvedLower === navHref.toLowerCase() && spineIds.length > 1) {
      continue;
    }
    const entry = findZipFile(resolvedPath);
    if (!entry) continue;
    const xhtml = await entry.async('string');
    const { title: chTitle, blocks } = htmlToBlocks(xhtml);
    const fileTocEntries =
      tocByFile.get(resolvedLower) ??
      tocByBasename.get(path.posix.basename(resolvedLower)) ??
      [];
    const primaryTocEntry =
      fileTocEntries[0] ??
      Array.from(tocByAnchor.entries()).find(([k]) => k.startsWith(`${resolvedLower}#`))?.[1];

    if (blocks.length === 0) {
      if (primaryTocEntry) {
        const entryIdx = tocEntries.indexOf(primaryTocEntry);
        const nextEntry = entryIdx >= 0 ? tocEntries[entryIdx + 1] : undefined;
        const hasDeeperChild = Boolean(nextEntry && nextEntry.depth > primaryTocEntry.depth);
        const isStandaloneCover =
          primaryTocEntry.label.trim().toLowerCase() === 'cover' && !hasDeeperChild;
        if (!isStandaloneCover) {
          chapters.push({
            id: `ch-${chapters.length + 1}`,
            title: primaryTocEntry.label,
            tocLevel: primaryTocEntry.depth,
            blocks: [
              {
                type: 'heading',
                level: Math.min(6, primaryTocEntry.depth + 1),
                text: primaryTocEntry.label,
              },
            ],
          });
        }
      }
      continue;
    }

    // Split spine file when it contains multiple top-level headings (h1) or subchapters (h1 + h2s, or multiple h2s)
    const h1Indices = blocks
      .map((b, idx) => (b.type === 'heading' && b.level === 1 ? idx : -1))
      .filter((idx) => idx >= 0);
    const h2Indices = blocks
      .map((b, idx) => (b.type === 'heading' && b.level <= 2 ? idx : -1))
      .filter((idx) => idx >= 0);

    const splitIndices =
      h2Indices.length >= 2 && (h1Indices.length <= 1 || spineIds.length <= 2)
        ? h2Indices
        : h1Indices.length >= 2
          ? h1Indices
          : [];

    if (splitIndices.length >= 2) {
      if (splitIndices[0] > 0) {
        const preBlocks = blocks.slice(0, splitIndices[0]);
        const safeDocTitle = chTitle && !isMachineTitle(chTitle) ? chTitle : undefined;
        chapters.push({
          id: `ch-${chapters.length + 1}`,
          title: primaryTocEntry?.label || safeDocTitle || title,
          ...(primaryTocEntry ? { tocLevel: primaryTocEntry.depth } : {}),
          blocks: preBlocks,
        });
      }
      for (let s = 0; s < splitIndices.length; s++) {
        const start = splitIndices[s];
        const end = s + 1 < splitIndices.length ? splitIndices[s + 1] : blocks.length;
        const slice = blocks.slice(start, end);
        const heading = slice[0];
        const sliceTitle =
          heading && heading.type === 'heading'
            ? heading.text
            : `Chapter ${chapters.length + 1}`;
        const matchedToc =
          fileTocEntries.find((e) => e.label.toLowerCase() === sliceTitle.toLowerCase()) ??
          (fileTocEntries.length === splitIndices.length ? fileTocEntries[s] : undefined);
        const derivedTocLevel = matchedToc
          ? matchedToc.depth
          : heading && heading.type === 'heading'
            ? Math.max(0, Math.min(6, heading.level - 1))
            : primaryTocEntry
              ? Math.min(6, primaryTocEntry.depth + 1)
              : undefined;
        chapters.push({
          id: `ch-${chapters.length + 1}`,
          title: matchedToc?.label || sliceTitle,
          ...(derivedTocLevel !== undefined ? { tocLevel: derivedTocLevel } : {}),
          blocks: slice,
        });
      }
      continue;
    }

    const heading = blocks.find(
      (b) => b.type === 'heading' && b.text.trim().toLowerCase() !== title.trim().toLowerCase()
    );
    const shortParagraph = blocks.find(
      (b) =>
        b.type === 'paragraph' &&
        b.text.length <= 80 &&
        b.text.trim().toLowerCase() !== title.trim().toLowerCase()
    );
    const safeDocTitle =
      chTitle &&
      !isMachineTitle(chTitle) &&
      chTitle.trim().toLowerCase() !== title.trim().toLowerCase()
        ? chTitle
        : undefined;
    const resolvedChapterTitle =
      primaryTocEntry?.label ||
      (heading && 'text' in heading ? heading.text : undefined) ||
      safeDocTitle ||
      (shortParagraph && 'text' in shortParagraph ? shortParagraph.text : undefined) ||
      `Chapter ${chapters.length + 1}`;

    chapters.push({
      id: `ch-${chapters.length + 1}`,
      title: resolvedChapterTitle,
      ...(primaryTocEntry ? { tocLevel: primaryTocEntry.depth } : {}),
      blocks,
    });
  }

  if (chapters.length === 0) {
    chapters.push({
      id: 'ch-1',
      title,
      blocks: [{ type: 'paragraph', text: '(No readable text chapters found in EPUB)' }],
    });
  }

  // Guard against repeated running-header / book-title strings appearing on >= 3 chapters
  const titleCounts = new Map<string, number>();
  for (const ch of chapters) {
    const key = ch.title.trim().toLowerCase();
    titleCounts.set(key, (titleCounts.get(key) ?? 0) + 1);
  }
  chapters.forEach((ch, idx) => {
    const key = ch.title.trim().toLowerCase();
    if ((titleCounts.get(key) ?? 0) >= 3) {
      const altHeading = ch.blocks.find(
        (b) => b.type === 'heading' && b.text.trim().toLowerCase() !== key
      );
      const altPara = ch.blocks.find(
        (b) =>
          b.type === 'paragraph' &&
          b.text.length <= 90 &&
          b.text.trim().toLowerCase() !== key
      );
      ch.title =
        (altHeading && 'text' in altHeading ? altHeading.text : undefined) ||
        (altPara && 'text' in altPara ? altPara.text : undefined) ||
        `Chapter ${idx + 1}`;
    }
  });

  return {
    title,
    author,
    format: 'epub',
    layoutType: 'reflowable',
    pageCount: estimatePageCount(chapters),
    chapters,
    coverImage,
  };
}

async function parseDocx(buffer: Buffer, filename: string): Promise<ParsedBookResult> {
  const result = await mammoth.convertToHtml({ buffer });
  const { blocks } = htmlToBlocks(result.value);
  const title = titleFromFilename(filename);
  const chapters: Chapter[] = [{ id: 'ch-1', title, blocks }];
  return {
    title,
    author: '',
    format: 'docx',
    layoutType: 'reflowable',
    pageCount: estimatePageCount(chapters),
    chapters,
  };
}

function parseFb2(buffer: Buffer, filename: string): ParsedBookResult {
  const xml = buffer.toString('utf-8');
  const $ = cheerio.load(xml, { xmlMode: true });
  const title = $('book-title').first().text().trim() || titleFromFilename(filename);
  const firstName = $('title-info author first-name').first().text().trim();
  const lastName = $('title-info author last-name').first().text().trim();
  const author = [firstName, lastName].filter(Boolean).join(' ');

  let coverImage: { data: Buffer; mimeType: string } | undefined;
  const firstBinary = $('binary').first();
  if (firstBinary.length) {
    const b64 = firstBinary.text().replace(/\s+/g, '');
    if (b64) {
      coverImage = {
        data: Buffer.from(b64, 'base64'),
        mimeType: firstBinary.attr('content-type') || 'image/jpeg',
      };
    }
  }

  const chapters: Chapter[] = [];
  $('body > section').each((idx, sec) => {
    const $sec = $(sec);
    const secTitle = $sec.children('title').text().replace(/\s+/g, ' ').trim() || `Section ${idx + 1}`;
    const blocks: ContentBlock[] = [{ type: 'heading', level: 1, text: secTitle }];
    $sec.find('p').each((_, p) => {
      if ($(p).parents('title').length > 0) return;
      const text = $(p).text().replace(/\s+/g, ' ').trim();
      if (text) blocks.push({ type: 'paragraph', text });
    });
    if (blocks.length > 0) {
      chapters.push({ id: `ch-${idx + 1}`, title: secTitle, blocks });
    }
  });

  if (chapters.length === 0) {
    chapters.push({ id: 'ch-1', title, blocks: [] });
  }

  return {
    title,
    author,
    format: 'fb2',
    layoutType: 'reflowable',
    pageCount: estimatePageCount(chapters),
    chapters,
    coverImage,
  };
}

const IMAGE_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

async function parseCbz(buffer: Buffer, filename: string): Promise<ParsedBookResult> {
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.values(zip.files)
    .filter((f) => !f.dir && IMAGE_MIME[path.extname(f.name).toLowerCase()])
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  if (entries.length === 0) {
    throw new UnsupportedFormatError('CBZ archive contains no supported images');
  }

  const cbzPages: ParsedCbzPage[] = [];
  for (const entry of entries) {
    const ext = path.extname(entry.name).toLowerCase();
    cbzPages.push({
      name: path.basename(entry.name),
      mimeType: IMAGE_MIME[ext] || 'image/jpeg',
      data: await entry.async('nodebuffer'),
    });
  }

  return {
    title: titleFromFilename(filename),
    author: '',
    format: 'cbz',
    layoutType: 'fixed',
    pageCount: cbzPages.length,
    chapters: [],
    coverImage: { data: cbzPages[0].data, mimeType: cbzPages[0].mimeType },
    cbzPages,
  };
}

async function parsePdf(buffer: Buffer, filename: string): Promise<ParsedBookResult> {
  const doc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const title = doc.getTitle()?.trim() || titleFromFilename(filename);
  const author = doc.getAuthor()?.trim() || '';
  const pageCount = Math.max(1, doc.getPageCount());
  return {
    title,
    author,
    format: 'pdf',
    layoutType: 'fixed',
    pageCount,
    chapters: [],
  };
}

async function convertViaCalibre(
  buffer: Buffer,
  filename: string,
  format: BookFormat,
  calibreBin = 'ebook-convert'
): Promise<ParsedBookResult> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localpaper-calibre-'));
  const inputPath = path.join(tmpDir, path.basename(filename));
  const outputPath = path.join(tmpDir, 'converted.epub');
  try {
    fs.writeFileSync(inputPath, buffer);
    await execFileAsync(calibreBin, [inputPath, outputPath], { timeout: 60_000 });
    const epubBuf = fs.readFileSync(outputPath);
    const parsed = await parseEpub(epubBuf, filename);
    return { ...parsed, format };
  } catch (err) {
    throw new UnsupportedFormatError(
      `Format ".${format}" requires Calibre (ebook-convert) installed on the server. Native formats: PDF, EPUB, TXT, MD, HTML, DOCX, FB2, CBZ. (${(err as Error).message})`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function parseBookBuffer(
  buffer: Buffer,
  filename: string,
  options: ParseOptions = {}
): Promise<ParsedBookResult> {
  const format = detectFormatFromFilename(filename);
  if (!format) {
    throw new UnsupportedFormatError(
      `Unsupported file extension for "${filename}". Supported: PDF, EPUB, TXT, MD, HTML, DOCX, FB2, CBZ (and MOBI/AZW3/RTF/ODT with Calibre).`
    );
  }

  switch (format) {
    case 'txt':
      return parseTxt(buffer, filename);
    case 'md':
      return parseMarkdown(buffer, filename);
    case 'html':
      return parseHtml(buffer, filename);
    case 'epub':
      return parseEpub(buffer, filename);
    case 'docx':
      return parseDocx(buffer, filename);
    case 'fb2':
      return parseFb2(buffer, filename);
    case 'cbz':
      return parseCbz(buffer, filename);
    case 'pdf':
      return parsePdf(buffer, filename);
    case 'mobi':
    case 'azw3':
    case 'rtf':
    case 'odt':
      return convertViaCalibre(buffer, filename, format, options.calibreBin);
  }
}
