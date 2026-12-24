import type { Chapter } from '@localpaper/shared';
import type { PaginatedPage } from './paginator.js';

export interface TocNode {
  id: string;
  title: string;
  pageNumber: number;
  children: TocNode[];
}

function getChapterLevel(chapter: Chapter, hasExplicitHierarchy: boolean): number {
  if (hasExplicitHierarchy && chapter.tocLevel !== undefined) {
    return chapter.tocLevel;
  }
  const t = chapter.title.trim();
  // Numbered subchapter like "1.2 Something" -> level 2, "1.2.3 Something" -> level 3
  const numMatch = /^(\d+(?:\.\d+)+)\b/.exec(t);
  if (numMatch) {
    return Math.min(6, numMatch[1].split('.').length);
  }
  // Part / Book sits above Chapter
  if (/^(part|parte|book|livro|libro)\b/i.test(t)) return 0;

  if (chapter.tocLevel !== undefined && !hasExplicitHierarchy) {
    // Flat tocLevel=0 alongside headings: prefer heading level when present
    const firstHeading = chapter.blocks.find((b) => b.type === 'heading');
    if (firstHeading && firstHeading.type === 'heading') {
      return firstHeading.level;
    }
    return 1;
  }

  const firstHeading = chapter.blocks.find((b) => b.type === 'heading');
  if (firstHeading && firstHeading.type === 'heading') {
    return firstHeading.level;
  }
  return 1;
}

/**
 * Builds a hierarchical TOC tree from reflowable chapters so subchapters
 * (higher heading levels like h2/h3 or numbered 1.1/1.2 sections) are nested
 * under their parent chapter for collapsible dropdown display.
 */
export function buildTocTree(chapters: Chapter[], pages: PaginatedPage[]): TocNode[] {
  if (chapters.length === 0) return [];

  const hasExplicitHierarchy = chapters.some((c) => (c.tocLevel ?? 0) > 0);

  const flat = chapters.map((ch) => {
    const targetPage =
      pages.find((p) => p.chapterId === ch.id)?.pageNumber ??
      pages.find((p) => p.chapterTitle === ch.title)?.pageNumber ??
      1;
    return {
      node: {
        id: ch.id,
        title: ch.title,
        pageNumber: targetPage,
        children: [] as TocNode[],
      },
      level: getChapterLevel(ch, hasExplicitHierarchy),
    };
  });

  const roots: TocNode[] = [];
  const stack: Array<{ node: TocNode; level: number }> = [];

  for (const item of flat) {
    while (stack.length > 0 && stack[stack.length - 1].level >= item.level) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(item.node);
    } else {
      stack[stack.length - 1].node.children.push(item.node);
    }
    stack.push(item);
  }

  return roots;
}

export function countTocNodes(nodes: TocNode[]): number {
  let count = 0;
  for (const n of nodes) {
    count += 1 + countTocNodes(n.children);
  }
  return count;
}

export function findActiveTocPath(
  nodes: TocNode[],
  currentPage: number
): { activeId: string | null; ancestorIds: string[] } {
  let activeId: string | null = null;
  let ancestorIds: string[] = [];

  const dfs = (list: TocNode[], ancestors: string[]) => {
    for (const node of list) {
      if (node.pageNumber <= currentPage) {
        activeId = node.id;
        ancestorIds = ancestors;
      }
      if (node.children.length > 0) {
        dfs(node.children, [...ancestors, node.id]);
      }
    }
  };

  dfs(nodes, []);
  return { activeId, ancestorIds };
}
