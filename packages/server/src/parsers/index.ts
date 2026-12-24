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
    const clean = decodeURIComponent(href.split('#')[0]).replace(/^\.\//, '');
    return path.posix.normalize(opfDir === '.' ? clean : path.posix.join(opfDir, clean));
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

  // Build TOC lookup from EPUB3 nav document and/or EPUB2 toc.ncx
  const tocByFile = new Map<string, string>();
  const tocByAnchor = new Map<string, string>();

  const registerTocLink = (baseDir: string, rawHref: string | undefined, rawLabel: string) => {
    const label = rawLabel.replace(/\s+/g, ' ').trim();
    if (!rawHref || !label) return;
    const [filePart, fragPart] = rawHref.split('#');
    const decodedFile = decodeURIComponent(filePart || '').replace(/^\.\//, '');
    const fullFile = (
      baseDir === '.' ? decodedFile : path.posix.normalize(path.posix.join(baseDir, decodedFile))
    ).toLowerCase();
    if (fragPart) {
      tocByAnchor.set(`${fullFile}#${decodeURIComponent(fragPart)}`, label);
    }
    if (!tocByFile.has(fullFile)) {
      tocByFile.set(fullFile, label);
    }
  };

  // 1) EPUB3 nav
  let navHref: string | null = null;
  for (const item of manifest.values()) {
    if (item.properties.split(/\s+/).includes('nav')) {
      navHref = resolveHref(item.href);
      const navEntry = findZipFile(navHref);
      if (navEntry) {
        const navHtml = await navEntry.async('string');
        const $nav = cheerio.load(navHtml);
        const navDir = path.posix.dirname(navHref);
        const tocNav = $nav('nav[epub\\:type*="toc"], nav[role="doc-toc"], nav').first();
        tocNav.find('a[href]').each((_, a) => {
          registerTocLink(navDir, $nav(a).attr('href'), $nav(a).text());
        });
      }
      break;
    }
  }

  // 2) EPUB2 toc.ncx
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
      $ncx('*').each((_, el) => {
        if (el.type !== 'tag') return;
        const local = (el.tagName || '').split(':').pop()?.toLowerCase();
        if (local !== 'navpoint') return;
        let label = '';
        let src: string | undefined;
        $ncx(el)
          .children()
          .each((__, child) => {
            if (child.type !== 'tag') return;
            const cLocal = (child.tagName || '').split(':').pop()?.toLowerCase();
            if (cLocal === 'navlabel') label = $ncx(child).text();
            if (cLocal === 'content') src = $ncx(child).attr('src');
          });
        registerTocLink(ncxDir, src, label);
      });
    }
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
    const coverFile = zip.file(resolveHref(coverItem.href));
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
    if (blocks.length === 0) continue;

    // If a single spine file contains multiple top-level headings (h1/h2), split into chapters
    const h1Indices = blocks
      .map((b, idx) => (b.type === 'heading' && b.level === 1 ? idx : -1))
      .filter((idx) => idx >= 0);
    const h2Indices = blocks
      .map((b, idx) => (b.type === 'heading' && b.level <= 2 ? idx : -1))
      .filter((idx) => idx >= 0);

    const splitIndices =
      h1Indices.length >= 2
        ? h1Indices
        : spineIds.length <= 2 && h2Indices.length >= 2
          ? h2Indices
          : [];

    if (splitIndices.length >= 2) {
      if (splitIndices[0] > 0) {
        const preBlocks = blocks.slice(0, splitIndices[0]);
        chapters.push({
          id: `ch-${chapters.length + 1}`,
          title: tocByFile.get(resolvedLower) || chTitle || title,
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
        chapters.push({
          id: `ch-${chapters.length + 1}`,
          title: sliceTitle,
          blocks: slice,
        });
      }
      continue;
    }

    const heading = blocks.find((b) => b.type === 'heading');
    const tocLabel =
      tocByFile.get(resolvedLower) ||
      Array.from(tocByAnchor.entries()).find(([k]) => k.startsWith(`${resolvedLower}#`))?.[1];
    const resolvedChapterTitle =
      tocLabel ||
      (heading && 'text' in heading ? heading.text : undefined) ||
      (chTitle && chTitle.toLowerCase() !== 'unknown' ? chTitle : undefined) ||
      `Chapter ${chapters.length + 1}`;

    chapters.push({
      id: `ch-${chapters.length + 1}`,
      title: resolvedChapterTitle,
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
