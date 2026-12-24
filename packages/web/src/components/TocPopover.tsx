import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, ChevronDown } from 'lucide-react';
import { findActiveTocPath, type TocNode } from '../engine/tocTree.js';

interface TocPopoverProps {
  nodes: TocNode[];
  currentPage?: number;
  onNavigate: (pageNumber: number) => void;
}

const TocTreeBranch: React.FC<{
  nodes: TocNode[];
  depth: number;
  expanded: Set<string>;
  activeId: string | null;
  activeRef: React.RefObject<HTMLButtonElement | null>;
  onToggle: (id: string) => void;
  onNavigate: (pageNumber: number) => void;
}> = ({ nodes, depth, expanded, activeId, activeRef, onToggle, onNavigate }) => {
  return (
    <ul className={depth === 0 ? 'lp-toc-list' : 'lp-toc-sublist'}>
      {nodes.map((node) => {
        const hasChildren = node.children.length > 0;
        const isOpen = expanded.has(node.id);
        const isActive = node.id === activeId;
        return (
          <li key={node.id} className="lp-toc-item">
            <div className="lp-toc-row" style={{ paddingLeft: `${depth * 14}px` }}>
              {hasChildren ? (
                <button
                  type="button"
                  className="lp-toc-toggle"
                  onClick={() => onToggle(node.id)}
                  aria-expanded={isOpen}
                  aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${node.title}`}
                >
                  {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
              ) : (
                <span className="lp-toc-spacer" />
              )}

              <button
                ref={isActive ? activeRef : undefined}
                type="button"
                className={`lp-toc-link ${isActive ? 'active' : ''}`}
                aria-current={isActive ? 'location' : undefined}
                onClick={() => onNavigate(node.pageNumber)}
              >
                <span className="lp-toc-title">{node.title}</span>
                <span className="lp-toc-pg">{node.pageNumber}</span>
              </button>
            </div>

            {hasChildren && isOpen && (
              <TocTreeBranch
                nodes={node.children}
                depth={depth + 1}
                expanded={expanded}
                activeId={activeId}
                activeRef={activeRef}
                onToggle={onToggle}
                onNavigate={onNavigate}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
};

export const TocPopover: React.FC<TocPopoverProps> = ({ nodes, currentPage, onNavigate }) => {
  const { activeId, ancestorIds } = useMemo(
    () =>
      currentPage !== undefined
        ? findActiveTocPath(nodes, currentPage)
        : { activeId: null, ancestorIds: [] },
    [nodes, currentPage]
  );

  // All subchapters start collapsed by default unless currentPage resolves an active ancestor chain
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(ancestorIds));
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (ancestorIds.length === 0) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const id of ancestorIds) {
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [ancestorIds]);

  useEffect(() => {
    if (activeId) {
      activeRef.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [activeId]);

  const handleToggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="lp-toc-popover" role="dialog" aria-label="Chapters">
      <h3>Chapters</h3>
      <TocTreeBranch
        nodes={nodes}
        depth={0}
        expanded={expanded}
        activeId={activeId}
        activeRef={activeRef}
        onToggle={handleToggle}
        onNavigate={onNavigate}
      />
    </div>
  );
};
