import { describe, it, expect } from 'vitest';
import type { Chapter } from '@localpaper/shared';
import type { PaginatedPage } from '../paginator.js';
import { buildTocTree, countTocNodes } from '../tocTree.js';

describe('buildTocTree (Hierarchical Subchapters)', () => {
  it('nests h2 subchapters beneath their parent h1 chapter', () => {
    const chapters: Chapter[] = [
      { id: 'c1', title: 'Chapter 1', blocks: [{ type: 'heading', level: 1, text: 'Chapter 1' }] },
      { id: 'c1-1', title: 'Section 1.1', blocks: [{ type: 'heading', level: 2, text: 'Section 1.1' }] },
      { id: 'c1-2', title: 'Section 1.2', blocks: [{ type: 'heading', level: 2, text: 'Section 1.2' }] },
      { id: 'c2', title: 'Chapter 2', blocks: [{ type: 'heading', level: 1, text: 'Chapter 2' }] },
    ];
    const pages: PaginatedPage[] = [
      { pageNumber: 1, chapterId: 'c1', chapterTitle: 'Chapter 1', lines: [] },
      { pageNumber: 3, chapterId: 'c1-1', chapterTitle: 'Section 1.1', lines: [] },
      { pageNumber: 6, chapterId: 'c1-2', chapterTitle: 'Section 1.2', lines: [] },
      { pageNumber: 9, chapterId: 'c2', chapterTitle: 'Chapter 2', lines: [] },
    ];

    const tree = buildTocTree(chapters, pages);
    expect(tree).toHaveLength(2);
    expect(tree[0].title).toBe('Chapter 1');
    expect(tree[0].children).toHaveLength(2);
    expect(tree[0].children[0]).toMatchObject({ title: 'Section 1.1', pageNumber: 3 });
    expect(tree[0].children[1]).toMatchObject({ title: 'Section 1.2', pageNumber: 6 });
    expect(tree[1]).toMatchObject({ title: 'Chapter 2', pageNumber: 9, children: [] });
    expect(countTocNodes(tree)).toBe(4);
  });

  it('nests numbered subchapters (1.1, 1.2) even without explicit heading blocks', () => {
    const chapters: Chapter[] = [
      { id: 'a', title: '1. Foundations', blocks: [{ type: 'paragraph', text: 'Intro' }] },
      { id: 'b', title: '1.1 Paper Fibers', blocks: [{ type: 'paragraph', text: 'Cotton' }] },
      { id: 'c', title: '1.2 Ink Chemistry', blocks: [{ type: 'paragraph', text: 'Iron gall' }] },
    ];
    const tree = buildTocTree(chapters, []);
    expect(tree).toHaveLength(1);
    expect(tree[0].children).toHaveLength(2);
  });
});
