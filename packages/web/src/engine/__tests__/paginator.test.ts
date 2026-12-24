import { describe, it, expect } from 'vitest';
import type { Chapter } from '@localpaper/shared';
import { paginateChapters } from '../paginator.js';

const mockMeasure = (text: string, fontSize: number) => text.length * fontSize * 0.52;

describe('Reflowable Paginator', () => {
  const sampleChapters: Chapter[] = [
    {
      id: 'ch-1',
      title: 'Chapter One',
      blocks: [
        { type: 'heading', level: 1, text: 'Chapter One' },
        {
          type: 'paragraph',
          text: Array.from({ length: 120 }, (_, i) => `word${i}`).join(' '),
        },
        { type: 'blockquote', text: 'A brief meditation on tactile reading and paper.' },
        { type: 'divider' },
        {
          type: 'paragraph',
          text: Array.from({ length: 140 }, (_, i) => `second${i}`).join(' '),
        },
      ],
    },
    {
      id: 'ch-2',
      title: 'Chapter Two',
      blocks: [
        { type: 'heading', level: 1, text: 'Chapter Two' },
        { type: 'paragraph', text: 'Short second chapter opening.' },
      ],
    },
  ];

  it('deterministically splits long chapters across multiple pages', () => {
    const pages = paginateChapters(sampleChapters, {
      pageWidth: 768,
      pageHeight: 1080,
      fontSize: 18,
      fontFamily: 'serif',
      measureText: mockMeasure,
    });

    expect(pages.length).toBeGreaterThanOrEqual(3);
    expect(pages[0].pageNumber).toBe(1);
    expect(pages[0].chapterTitle).toBe('Chapter One');
    // Chapter Two starts on a fresh page
    const ch2Page = pages.find((p) => p.chapterTitle === 'Chapter Two');
    expect(ch2Page).toBeDefined();
    expect(ch2Page!.lines[0].text).toContain('Chapter Two');
  });

  it('increases page count when fontSize increases', () => {
    const small = paginateChapters(sampleChapters, {
      pageWidth: 768,
      pageHeight: 1080,
      fontSize: 14,
      fontFamily: 'serif',
      measureText: mockMeasure,
    });
    const large = paginateChapters(sampleChapters, {
      pageWidth: 768,
      pageHeight: 1080,
      fontSize: 24,
      fontFamily: 'serif',
      measureText: mockMeasure,
    });

    expect(large.length).toBeGreaterThan(small.length);
  });

  it('returns at least one page even for empty chapters', () => {
    const pages = paginateChapters([], {
      pageWidth: 768,
      pageHeight: 1080,
      fontSize: 17,
      fontFamily: 'serif',
      measureText: mockMeasure,
    });
    expect(pages).toHaveLength(1);
  });
});
