import { describe, it, expect } from 'vitest';
import type { Chapter } from '@localpaper/shared';
import type { PaginatedPage } from '../paginator.js';
import { buildTocTree, countTocNodes, findActiveTocPath } from '../tocTree.js';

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

  it('respects explicit chapter.tocLevel over fallback regex heuristics', () => {
    const chapters: Chapter[] = [
      {
        id: 'p1',
        title: '1.2 Looks Like Subchapter But Is Top Level',
        tocLevel: 0,
        blocks: [{ type: 'heading', level: 3, text: 'Ignored heading level' }],
      },
      {
        id: 'c1',
        title: 'Part I Looks Like Top Level But Is Nested',
        tocLevel: 1,
        blocks: [{ type: 'heading', level: 1, text: 'Ignored heading level' }],
      },
      {
        id: 'g1',
        title: 'Deep Grandchild',
        tocLevel: 2,
        blocks: [],
      },
    ];
    const pages: PaginatedPage[] = [
      { pageNumber: 1, chapterId: 'p1', chapterTitle: 'p1', lines: [] },
      { pageNumber: 4, chapterId: 'c1', chapterTitle: 'c1', lines: [] },
      { pageNumber: 7, chapterId: 'g1', chapterTitle: 'g1', lines: [] },
    ];

    const tree = buildTocTree(chapters, pages);
    expect(tree).toHaveLength(1);
    expect(tree[0].id).toBe('p1');
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].id).toBe('c1');
    expect(tree[0].children[0].children).toHaveLength(1);
    expect(tree[0].children[0].children[0].id).toBe('g1');
  });

  it('infers nesting for flat tocLevel=0 EPUBs with numbered subchapters like 1.2', () => {
    const chapters: Chapter[] = [
      { id: 'c1', title: '1. Foundations', tocLevel: 0, blocks: [] },
      { id: 'c1-1', title: '1.1 Paper', tocLevel: 0, blocks: [] },
      { id: 'c1-2', title: '1.2 Ink', tocLevel: 0, blocks: [] },
      { id: 'c1-2-1', title: '1.2.1 Gall', tocLevel: 0, blocks: [] },
      { id: 'c2', title: '2. Binding', tocLevel: 0, blocks: [] },
    ];
    const tree = buildTocTree(chapters, []);
    expect(tree).toHaveLength(2);
    expect(tree[0].title).toBe('1. Foundations');
    expect(tree[0].children).toHaveLength(2);
    expect(tree[0].children[1].title).toBe('1.2 Ink');
    expect(tree[0].children[1].children).toHaveLength(1);
    expect(tree[0].children[1].children[0].title).toBe('1.2.1 Gall');
  });

  it('findActiveTocPath identifies active node ID and full ancestor chain across edge pages', () => {
    const tree = [
      {
        id: 'part-1',
        title: 'Part I',
        pageNumber: 3,
        children: [
          {
            id: 'ch-1',
            title: 'Chapter 1',
            pageNumber: 3,
            children: [
              { id: 'sec-1', title: 'Section 1.1', pageNumber: 5, children: [] },
              { id: 'sec-2', title: 'Section 1.2', pageNumber: 9, children: [] },
            ],
          },
        ],
      },
      {
        id: 'part-2',
        title: 'Part II',
        pageNumber: 15,
        children: [],
      },
    ];

    expect(findActiveTocPath([], 1)).toEqual({ activeId: null, ancestorIds: [] });
    // Before first chapter
    expect(findActiveTocPath(tree, 1)).toEqual({ activeId: null, ancestorIds: [] });
    // Exact start page (parent and first child both start on page 3 -> picks child)
    expect(findActiveTocPath(tree, 3)).toEqual({
      activeId: 'ch-1',
      ancestorIds: ['part-1'],
    });
    // Mid-chapter nested grandchild
    expect(findActiveTocPath(tree, 7)).toEqual({
      activeId: 'sec-1',
      ancestorIds: ['part-1', 'ch-1'],
    });
    // Next sibling grandchild
    expect(findActiveTocPath(tree, 12)).toEqual({
      activeId: 'sec-2',
      ancestorIds: ['part-1', 'ch-1'],
    });
    // Top-level next part
    expect(findActiveTocPath(tree, 15)).toEqual({
      activeId: 'part-2',
      ancestorIds: [],
    });
  });
});
