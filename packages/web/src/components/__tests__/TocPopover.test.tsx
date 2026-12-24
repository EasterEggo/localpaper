import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { TocNode } from '../../engine/tocTree.js';
import { TocPopover } from '../TocPopover.js';

const SAMPLE_TREE: TocNode[] = [
  {
    id: 'ch-1',
    title: 'Part I: Foundations',
    pageNumber: 1,
    children: [
      { id: 'ch-1-1', title: '1.1 Paper', pageNumber: 3, children: [] },
      { id: 'ch-1-2', title: '1.2 Light', pageNumber: 7, children: [] },
    ],
  },
  {
    id: 'ch-2',
    title: 'Part II: Practice',
    pageNumber: 12,
    children: [],
  },
];

describe('TocPopover (Collapsible Subchapters)', () => {
  it('hides subchapters by default and toggles them in a dropdown on click', () => {
    const onNavigate = vi.fn();
    render(<TocPopover nodes={SAMPLE_TREE} onNavigate={onNavigate} />);

    // Top-level chapters visible; subchapters hidden by default
    expect(screen.getByText('Part I: Foundations')).toBeInTheDocument();
    expect(screen.getByText('Part II: Practice')).toBeInTheDocument();
    expect(screen.queryByText('1.1 Paper')).not.toBeInTheDocument();

    // Expand dropdown
    const toggle = screen.getByLabelText('Expand Part I: Foundations');
    fireEvent.click(toggle);
    expect(screen.getByText('1.1 Paper')).toBeInTheDocument();
    expect(screen.getByText('1.2 Light')).toBeInTheDocument();

    // Clicking a subchapter navigates to its page
    fireEvent.click(screen.getByText('1.2 Light'));
    expect(onNavigate).toHaveBeenCalledWith(7);

    // Collapse dropdown again
    fireEvent.click(screen.getByLabelText('Collapse Part I: Foundations'));
    expect(screen.queryByText('1.1 Paper')).not.toBeInTheDocument();
  });

  it('auto-expands ancestor branches and marks the active chapter when currentPage is provided', () => {
    render(<TocPopover nodes={SAMPLE_TREE} currentPage={8} onNavigate={vi.fn()} />);

    // Ancestor branch Part I: Foundations is auto-expanded so 1.2 Light is visible immediately
    expect(screen.getByText('1.1 Paper')).toBeInTheDocument();
    const activeBtn = screen.getByText('1.2 Light').closest('button');
    expect(activeBtn).toHaveClass('active');
    expect(activeBtn).toHaveAttribute('aria-current', 'location');
  });
});
