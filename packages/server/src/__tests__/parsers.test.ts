import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import {
  isMachineTitle,
  parseBookBuffer,
  UnsupportedFormatError,
} from '../parsers/index.js';

async function createSampleEpub(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0"?>
     <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
       <rootfiles>
         <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
       </rootfiles>
     </container>`
  );
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="utf-8"?>
     <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
       <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
         <dc:title>The Art of Paper</dc:title>
         <dc:creator>Ada Lovelace</dc:creator>
       </metadata>
       <manifest>
         <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
       </manifest>
       <spine>
         <itemref idref="ch1"/>
       </spine>
     </package>`
  );
  zip.file(
    'OEBPS/ch1.xhtml',
    `<html xmlns="http://www.w3.org/1999/xhtml">
       <body>
         <h1>Chapter One</h1>
         <p>Ink settles gently into cotton fibers.</p>
         <blockquote>To read is to voyage through time.</blockquote>
       </body>
     </html>`
  );
  return Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
}

async function createSampleCbz(): Promise<Buffer> {
  const zip = new JSZip();
  // 1x1 transparent PNG
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64'
  );
  zip.file('page_02.png', png);
  zip.file('page_01.png', png);
  return Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
}

async function createSamplePdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle('Sample Manual');
  doc.setAuthor('LocalPaper Author');
  doc.addPage([400, 600]);
  doc.addPage([400, 600]);
  doc.addPage([400, 600]);
  return Buffer.from(await doc.save());
}

describe('Multi-format Book Parsers', () => {
  it('parses plain text (.txt) with chapter splitting', async () => {
    const raw = Buffer.from(
      'Chapter 1: Dawn\n\nThe sun rose over the quiet library.\n\nPages rustled softly.\n\nChapter 2: Dusk\n\nCandlelight flickered across the desk.',
      'utf-8'
    );
    const parsed = await parseBookBuffer(raw, 'Quiet_Library.txt');
    expect(parsed.format).toBe('txt');
    expect(parsed.layoutType).toBe('reflowable');
    expect(parsed.title).toBe('Quiet Library');
    expect(parsed.chapters.length).toBeGreaterThanOrEqual(2);
    expect(parsed.chapters[0].title).toContain('Chapter 1');
  });

  it('parses Markdown (.md) preserving headings, paragraphs, blockquotes, and code', async () => {
    const md = Buffer.from(
      '# My Notes\n\nFirst paragraph here.\n\n> A wise quote\n\n```js\nconst x = 1;\n```\n',
      'utf-8'
    );
    const parsed = await parseBookBuffer(md, 'notes.md');
    expect(parsed.format).toBe('md');
    expect(parsed.title).toBe('My Notes');
    const types = parsed.chapters.flatMap((c) => c.blocks.map((b) => b.type));
    expect(types).toContain('heading');
    expect(types).toContain('paragraph');
    expect(types).toContain('blockquote');
    expect(types).toContain('code');
  });

  it('parses HTML (.html) extracting title and body blocks', async () => {
    const html = Buffer.from(
      '<html><head><title>HTML Essay</title></head><body><h1>Intro</h1><p>Hello world.</p></body></html>',
      'utf-8'
    );
    const parsed = await parseBookBuffer(html, 'essay.html');
    expect(parsed.format).toBe('html');
    expect(parsed.title).toBe('HTML Essay');
    expect(parsed.chapters[0].blocks.length).toBeGreaterThanOrEqual(2);
  });

  it('parses EPUB (.epub) extracting metadata and XHTML spine chapters', async () => {
    const epub = await createSampleEpub();
    const parsed = await parseBookBuffer(epub, 'art-of-paper.epub');
    expect(parsed.format).toBe('epub');
    expect(parsed.layoutType).toBe('reflowable');
    expect(parsed.title).toBe('The Art of Paper');
    expect(parsed.author).toBe('Ada Lovelace');
    expect(parsed.chapters).toHaveLength(1);
    expect(parsed.chapters[0].blocks.some((b) => b.type === 'blockquote')).toBe(true);
  });

  it('recognizes EPUB2 chapters from toc.ncx even when XHTML has no h1 headings', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
    );
    zip.file(
      'content.opf',
      `<?xml version="1.0" encoding="utf-8"?>
       <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
         <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>NCX Novel</dc:title></metadata>
         <manifest>
           <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
           <item id="p1" href="part1.xhtml" media-type="application/xhtml+xml"/>
           <item id="p2" href="part2.xhtml" media-type="application/xhtml+xml"/>
         </manifest>
         <spine toc="ncx">
           <itemref idref="p1"/>
           <itemref idref="p2"/>
         </spine>
       </package>`
    );
    zip.file(
      'toc.ncx',
      `<?xml version="1.0" encoding="utf-8"?>
       <ncx xmlns="http://www.daisy.org/z3986/2005/ncx/">
         <navMap>
           <navPoint id="n1"><navLabel><text>Prologue: The Storm</text></navLabel><content src="part1.xhtml"/></navPoint>
           <navPoint id="n2"><navLabel><text>Chapter 1: Awakening</text></navLabel><content src="part2.xhtml"/></navPoint>
         </navMap>
       </ncx>`
    );
    zip.file('part1.xhtml', '<html><body><p>Thunder rolled across the valley.</p></body></html>');
    zip.file('part2.xhtml', '<html><body><p>Morning light broke through the clouds.</p></body></html>');

    const buf = Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
    const parsed = await parseBookBuffer(buf, 'ncx-novel.epub');
    expect(parsed.chapters).toHaveLength(2);
    expect(parsed.chapters[0].title).toBe('Prologue: The Storm');
    expect(parsed.chapters[1].title).toBe('Chapter 1: Awakening');
  });

  it('splits a single-file EPUB into multiple chapters using headings', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
    );
    zip.file(
      'OEBPS/content.opf',
      `<?xml version="1.0" encoding="utf-8"?>
       <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
         <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Single File Book</dc:title></metadata>
         <manifest>
           <item id="all" href="book.xhtml" media-type="application/xhtml+xml"/>
         </manifest>
         <spine><itemref idref="all"/></spine>
       </package>`
    );
    zip.file(
      'OEBPS/book.xhtml',
      `<html><body>
        <h1>Part I: Beginning</h1><p>First section text.</p>
        <h1>Part II: Middle</h1><p>Second section text.</p>
        <h1>Part III: End</h1><p>Final section text.</p>
      </body></html>`
    );

    const buf = Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
    const parsed = await parseBookBuffer(buf, 'single-file.epub');
    expect(parsed.chapters).toHaveLength(3);
    expect(parsed.chapters.map((c) => c.title)).toEqual([
      'Part I: Beginning',
      'Part II: Middle',
      'Part III: End',
    ]);
  });

  it('extracts nested subchapters (h2 like 1.1, 1.2) inside multi-file EPUB chapters', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
    );
    zip.file(
      'content.opf',
      `<?xml version="1.0" encoding="utf-8"?>
       <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
         <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Multi Chapter</dc:title></metadata>
         <manifest>
           <item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
           <item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
           <item id="c3" href="ch3.xhtml" media-type="application/xhtml+xml"/>
         </manifest>
         <spine>
           <itemref idref="c1"/>
           <itemref idref="c2"/>
           <itemref idref="c3"/>
         </spine>
       </package>`
    );
    zip.file(
      'ch1.xhtml',
      `<html><body>
        <h1>1. Foundations</h1><p>Overview text.</p>
        <h2>1.1 Paper</h2><p>Cotton fibers.</p>
        <h2>1.2 Ink</h2><p>Iron gall.</p>
      </body></html>`
    );
    zip.file('ch2.xhtml', '<html><body><h1>2. Binding</h1><p>Thread and glue.</p></body></html>');
    zip.file('ch3.xhtml', '<html><body><h1>3. Epilogue</h1><p>Final words.</p></body></html>');

    const buf = Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
    const parsed = await parseBookBuffer(buf, 'multi-sub.epub');
    expect(parsed.chapters.map((c) => c.title)).toEqual([
      '1. Foundations',
      '1.1 Paper',
      '1.2 Ink',
      '2. Binding',
      '3. Epilogue',
    ]);
    expect(parsed.chapters[0].tocLevel).toBeLessThan(parsed.chapters[1].tocLevel!);
  });

  it('prefers full toc.ncx over a 1-entry EPUB3 nav and never repeats the book title as every chapter name', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
    );
    zip.file(
      'OEBPS/content.opf',
      `<?xml version="1.0" encoding="utf-8"?>
       <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
         <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>O Conde De Monte Cristo</dc:title></metadata>
         <manifest>
           <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
           <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
           <item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
           <item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
         </manifest>
         <spine toc="ncx">
           <itemref idref="c1"/>
           <itemref idref="c2"/>
         </spine>
       </package>`
    );
    zip.file(
      'OEBPS/nav.xhtml',
      `<html><body><nav epub:type="toc"><ol><li><a href="text/ch1.xhtml">O Conde De Monte Cristo</a></li></ol></nav></body></html>`
    );
    zip.file(
      'OEBPS/toc.ncx',
      `<?xml version="1.0" encoding="utf-8"?>
       <ncx xmlns="http://www.daisy.org/z3986/2005/ncx/">
         <navMap>
           <navPoint id="n1"><navLabel><text>I. Marselha — A Chegada</text></navLabel><content src="text/ch1.xhtml"/></navPoint>
           <navPoint id="n2"><navLabel><text>II. Pai e Filho</text></navLabel><content src="text/ch2.xhtml"/></navPoint>
         </navMap>
       </ncx>`
    );
    zip.file(
      'OEBPS/text/ch1.xhtml',
      `<html><head><title>O Conde De Monte Cristo</title></head><body><p>Em 24 de fevereiro de 1815...</p></body></html>`
    );
    zip.file(
      'OEBPS/text/ch2.xhtml',
      `<html><head><title>O Conde De Monte Cristo</title></head><body><p>Edmond Dantès subiu as escadas...</p></body></html>`
    );

    const buf = Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
    const parsed = await parseBookBuffer(buf, 'monte-cristo.epub');
    expect(parsed.chapters.map((c) => c.title)).toEqual([
      'I. Marselha — A Chegada',
      'II. Pai e Filho',
    ]);
  });

  it('never repeats a shared running-header/subtitle across chapters even when dc:title differs', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
    );
    zip.file(
      'content.opf',
      `<?xml version="1.0" encoding="utf-8"?>
       <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
         <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>O Conde de Monte Cristo (Edição Completa)</dc:title></metadata>
         <manifest>
           <item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
           <item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/>
           <item id="c3" href="c3.xhtml" media-type="application/xhtml+xml"/>
         </manifest>
         <spine>
           <itemref idref="c1"/>
           <itemref idref="c2"/>
           <itemref idref="c3"/>
         </spine>
       </package>`
    );
    zip.file('c1.xhtml', '<html><head><title>O Conde De Monte Cristo</title></head><body><p>Capítulo I</p><p>Texto 1</p></body></html>');
    zip.file('c2.xhtml', '<html><head><title>O Conde De Monte Cristo</title></head><body><p>Capítulo II</p><p>Texto 2</p></body></html>');
    zip.file('c3.xhtml', '<html><head><title>O Conde De Monte Cristo</title></head><body><p>Capítulo III</p><p>Texto 3</p></body></html>');

    const buf = Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
    const parsed = await parseBookBuffer(buf, 'monte.epub');
    expect(parsed.chapters.map((c) => c.title)).toEqual([
      'Capítulo I',
      'Capítulo II',
      'Capítulo III',
    ]);
  });

  it('parses FictionBook (.fb2) extracting metadata and sections', async () => {
    const fb2 = Buffer.from(
      `<?xml version="1.0" encoding="utf-8"?>
       <FictionBook>
         <description>
           <title-info>
             <book-title>Northern Tales</book-title>
             <author><first-name>Elena</first-name><last-name>Vance</last-name></author>
           </title-info>
         </description>
         <body>
           <section>
             <title><p>Prologue</p></title>
             <p>Snow fell gently on the rooftops.</p>
           </section>
         </body>
       </FictionBook>`,
      'utf-8'
    );
    const parsed = await parseBookBuffer(fb2, 'tales.fb2');
    expect(parsed.format).toBe('fb2');
    expect(parsed.title).toBe('Northern Tales');
    expect(parsed.author).toBe('Elena Vance');
    expect(parsed.chapters[0].blocks.some((b) => b.type === 'paragraph')).toBe(true);
  });

  it('parses Comic Archive (.cbz) in sorted page order with fixed layout', async () => {
    const cbz = await createSampleCbz();
    const parsed = await parseBookBuffer(cbz, 'issue-1.cbz');
    expect(parsed.format).toBe('cbz');
    expect(parsed.layoutType).toBe('fixed');
    expect(parsed.pageCount).toBe(2);
    expect(parsed.cbzPages).toHaveLength(2);
    expect(parsed.cbzPages![0].name).toBe('page_01.png');
    expect(parsed.coverImage).toBeDefined();
  });

  it('parses PDF (.pdf) extracting metadata and exact page count', async () => {
    const pdf = await createSamplePdf();
    const parsed = await parseBookBuffer(pdf, 'manual.pdf');
    expect(parsed.format).toBe('pdf');
    expect(parsed.layoutType).toBe('fixed');
    expect(parsed.title).toBe('Sample Manual');
    expect(parsed.author).toBe('LocalPaper Author');
    expect(parsed.pageCount).toBe(3);
  });

  it('preserves nested EPUB2 toc.ncx tocLevel hierarchy including empty section cover pages', async () => {
    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
    );
    zip.file(
      'OEBPS/content.opf',
      `<?xml version="1.0" encoding="utf-8"?>
       <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
         <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Anthology</dc:title></metadata>
         <manifest>
           <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
           <item id="part1" href="part0000.html" media-type="application/xhtml+xml"/>
           <item id="book1" href="book1.html" media-type="application/xhtml+xml"/>
           <item id="ch1" href="ch1.html" media-type="application/xhtml+xml"/>
         </manifest>
         <spine toc="ncx">
           <itemref idref="part1"/>
           <itemref idref="book1"/>
           <itemref idref="ch1"/>
         </spine>
       </package>`
    );
    zip.file(
      'OEBPS/toc.ncx',
      `<?xml version="1.0" encoding="utf-8"?>
       <ncx xmlns="http://www.daisy.org/z3986/2005/ncx/">
         <navMap>
           <navPoint id="p1">
             <navLabel><text>Part I: Collected Works</text></navLabel>
             <content src="part0000.html"/>
             <navPoint id="b1">
               <navLabel><text>Book One</text></navLabel>
               <content src="book1.html"/>
               <navPoint id="c1">
                 <navLabel><text>Chapter 1: Beginnings</text></navLabel>
                 <content src="ch1.html"/>
               </navPoint>
             </navPoint>
           </navPoint>
         </navMap>
       </ncx>`
    );
    zip.file(
      'OEBPS/part0000.html',
      '<html><body><img src="cover.jpg" alt="Part I"/></body></html>'
    );
    zip.file('OEBPS/book1.html', '<html><body><p>Book one intro paragraph.</p></body></html>');
    zip.file('OEBPS/ch1.html', '<html><body><p>Chapter body text.</p></body></html>');

    const buf = Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
    const parsed = await parseBookBuffer(buf, 'anthology.epub');
    expect(parsed.chapters).toHaveLength(3);
    expect(parsed.chapters[0]).toMatchObject({
      title: 'Part I: Collected Works',
      tocLevel: 0,
    });
    expect(parsed.chapters[1]).toMatchObject({
      title: 'Book One',
      tocLevel: 1,
    });
    expect(parsed.chapters[2]).toMatchObject({
      title: 'Chapter 1: Beginnings',
      tocLevel: 2,
    });
  });

  it('rejects machine <title> IDs like ebook_1984-4 while preserving literary titles and avoiding dual-TOC duplication', async () => {
    expect(isMachineTitle('ebook_1984-4')).toBe(true);
    expect(isMachineTitle('index_split_003')).toBe(true);
    expect(isMachineTitle('unknown')).toBe(true);
    expect(isMachineTitle('Catch-22')).toBe(false);
    expect(isMachineTitle('Self-Portrait')).toBe(false);

    const zip = new JSZip();
    zip.file(
      'META-INF/container.xml',
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
    );
    zip.file(
      'OEBPS/content.opf',
      `<?xml version="1.0" encoding="utf-8"?>
       <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
         <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Dual TOC Novel</dc:title></metadata>
         <manifest>
           <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
           <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
           <item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
           <item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/>
           <item id="c3" href="c3.xhtml" media-type="application/xhtml+xml"/>
         </manifest>
         <spine toc="ncx">
           <itemref idref="c1"/>
           <itemref idref="c2"/>
           <itemref idref="c3"/>
         </spine>
       </package>`
    );
    zip.file(
      'OEBPS/nav.xhtml',
      `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
         <body>
           <nav epub:type="toc">
             <ol>
               <li><a href="c1.xhtml">Section Alpha</a>
                 <ol>
                   <li><a href="c1.xhtml">Section Alpha</a></li>
                 </ol>
               </li>
             </ol>
           </nav>
         </body>
       </html>`
    );
    zip.file(
      'OEBPS/toc.ncx',
      `<?xml version="1.0" encoding="utf-8"?>
       <ncx xmlns="http://www.daisy.org/z3986/2005/ncx/">
         <navMap>
           <navPoint id="n1"><navLabel><text>NCX Duplicate Alpha</text></navLabel><content src="c1.xhtml"/></navPoint>
           <navPoint id="n2"><navLabel><text>NCX Second</text></navLabel><content src="c2.xhtml"/></navPoint>
         </navMap>
       </ncx>`
    );
    zip.file(
      'OEBPS/c1.xhtml',
      '<html><head><title>ebook_1984-4</title></head><body><p>Opening prose here.</p></body></html>'
    );
    zip.file(
      'OEBPS/c2.xhtml',
      '<html><head><title>ebook_1984-4</title></head><body><p>Capítulo 1</p><p>Longer narrative body paragraph that continues the story in Spanish.</p></body></html>'
    );
    zip.file(
      'OEBPS/c3.xhtml',
      '<html><head><title>Catch-22</title></head><body><p>That was some catch, that Catch-22.</p></body></html>'
    );

    const buf = Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
    const parsed = await parseBookBuffer(buf, 'dual-toc.epub');
    expect(parsed.chapters).toHaveLength(3);
    // Uses EPUB3 nav label, does not fall back to toc.ncx when nav has entries
    expect(parsed.chapters[0].title).toBe('Section Alpha');
    expect(parsed.chapters[0].tocLevel).toBe(0);
    // Rejects machine <title> ebook_1984-4 and picks short opening paragraph 'Capítulo 1'
    expect(parsed.chapters[1].title).toBe('Capítulo 1');
    // Preserves legitimate hyphenated literary title in <title>
    expect(parsed.chapters[2].title).toBe('Catch-22');
  });

  it('throws UnsupportedFormatError when a Calibre-only format is uploaded without ebook-convert', async () => {
    await expect(
      parseBookBuffer(Buffer.from('dummy'), 'book.mobi', { calibreBin: '__nonexistent_calibre_bin__' })
    ).rejects.toThrow(UnsupportedFormatError);
  });
});
