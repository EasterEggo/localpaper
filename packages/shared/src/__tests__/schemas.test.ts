import { describe, it, expect } from 'vitest';
import {
  DEFAULT_READER_SETTINGS,
  ReaderSettingsSchema,
  AnnotationStrokeSchema,
  BookMetadataSchema,
  PAPER_COLOR_PRESETS,
  LIGHT_PRESETS,
  detectFormatFromFilename,
} from '../schemas.js';

describe('Shared Schemas', () => {
  it('validates DEFAULT_READER_SETTINGS cleanly', () => {
    const parsed = ReaderSettingsSchema.parse(DEFAULT_READER_SETTINGS);
    expect(parsed.paperWeight).toBe(90);
    expect(parsed.paperColor).toBe('ivory');
    expect(parsed.lightPreset).toBe('lamp');
    expect(parsed.paperAge).toBeGreaterThanOrEqual(0);
    expect(parsed.paperWear).toBeGreaterThanOrEqual(0);
  });

  it('rejects out-of-range paper physics values', () => {
    expect(() =>
      ReaderSettingsSchema.parse({ ...DEFAULT_READER_SETTINGS, paperWeight: 10 })
    ).toThrow();
    expect(() =>
      ReaderSettingsSchema.parse({ ...DEFAULT_READER_SETTINGS, paperAge: 150 })
    ).toThrow();
    expect(() =>
      ReaderSettingsSchema.parse({ ...DEFAULT_READER_SETTINGS, paperWear: -5 })
    ).toThrow();
  });

  it('validates pencil, marker, and pen annotation strokes', () => {
    const stroke = AnnotationStrokeSchema.parse({
      id: 'stroke-1',
      tool: 'marker',
      color: '#f5e050',
      width: 18,
      opacity: 0.45,
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.5, y: 0.21, p: 0.8 },
      ],
    });
    expect(stroke.tool).toBe('marker');
    expect(stroke.points).toHaveLength(2);
  });

  it('rejects annotation stroke points outside normalized [0, 1] bounds', () => {
    expect(() =>
      AnnotationStrokeSchema.parse({
        id: 'bad',
        tool: 'pencil',
        color: '#222222',
        width: 2,
        opacity: 0.8,
        points: [{ x: 1.5, y: 0.2 }],
      })
    ).toThrow();
  });

  it('validates BookMetadataSchema', () => {
    const book = BookMetadataSchema.parse({
      id: 'book-123',
      title: 'Meditations',
      author: 'Marcus Aurelius',
      format: 'epub',
      layoutType: 'reflowable',
      pageCount: 240,
      coverColor: '#4a3525',
      hasCoverImage: false,
      currentPage: 1,
      fileSize: 102400,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    expect(book.format).toBe('epub');
    expect(book.layoutType).toBe('reflowable');
  });

  it('provides paper color and light presets', () => {
    expect(PAPER_COLOR_PRESETS.ivory.hex).toMatch(/^#[0-9a-f]{6}$/i);
    expect(PAPER_COLOR_PRESETS.night.inkHex).toMatch(/^#[0-9a-f]{6}$/i);
    expect(LIGHT_PRESETS.candlelight.flicker).toBeGreaterThan(0);
    expect(LIGHT_PRESETS.daylight.flicker).toBe(0);
  });

  it('detects supported book formats from filenames', () => {
    expect(detectFormatFromFilename('novel.epub')).toBe('epub');
    expect(detectFormatFromFilename('Paper.PDF')).toBe('pdf');
    expect(detectFormatFromFilename('notes.markdown')).toBe('md');
    expect(detectFormatFromFilename('story.fb2')).toBe('fb2');
    expect(detectFormatFromFilename('comic.cbz')).toBe('cbz');
    expect(detectFormatFromFilename('doc.docx')).toBe('docx');
    expect(detectFormatFromFilename('ebook.mobi')).toBe('mobi');
    expect(detectFormatFromFilename('unknown.xyz')).toBeNull();
  });
});
