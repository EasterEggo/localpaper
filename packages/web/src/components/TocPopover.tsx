import React, { useState } from 'react';
import { ChevronRight, ChevronDown } from 'lucide-react';
import type { TocNode } from '../engine/tocTree.js';

interface TocPopoverProps {
  nodes: TocNode[];
  onNavigate: (pageNumber: number) => void;
}

const TocTreeBranch: React.FC<{
  nodes: TocNode[];
  depth: number;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  onNavigate: (pageNumber: number) => void;
}> = ({ nodes, depth, expanded, onToggle, onNavigate }) => {
  return (
    <ul className={depth === 0 ? 'lp-toc-list' : 'lp-toc-sublist'}>
      {nodes.map((node) => {
        const hasChildren = node.children.length > 0;
        const isOpen = expanded.has(node.id);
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
                type="button"
                className="lp-toc-link"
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

export const TocPopover: React.FC<TocPopoverProps> = ({ nodes, onNavigate }) => {
  // All subchapters start collapsed by default
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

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
        onToggle={handleToggle}
        onNavigate={onNavigate}
      />
    </div>
  );
};
