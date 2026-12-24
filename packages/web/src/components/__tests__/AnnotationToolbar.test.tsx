import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AnnotationToolbar, type ToolState } from '../AnnotationToolbar.js';

describe('AnnotationToolbar', () => {
  const initial: ToolState = {
    tool: 'read',
    color: '#2b2a29',
    width: 2.5,
    opacity: 0.85,
  };

  it('switches between pencil, marker, pen, and eraser with sensible defaults', () => {
    const onChange = vi.fn();
    render(
      <AnnotationToolbar
        state={initial}
        canUndo={true}
        canRedo={false}
        onChange={onChange}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        onClearPage={vi.fn()}
      />
    );

    fireEvent.click(screen.getByLabelText('Pencil'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'pencil', opacity: 0.85 })
    );

    fireEvent.click(screen.getByLabelText('Marker'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'marker', width: 22, opacity: 0.48 })
    );

    fireEvent.click(screen.getByLabelText('Eraser'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ tool: 'eraser' }));
  });

  it('fires undo callback when enabled', () => {
    const onUndo = vi.fn();
    render(
      <AnnotationToolbar
        state={{ ...initial, tool: 'pencil' }}
        canUndo={true}
        canRedo={false}
        onChange={vi.fn()}
        onUndo={onUndo}
        onRedo={vi.fn()}
        onClearPage={vi.fn()}
      />
    );

    fireEvent.click(screen.getByLabelText('Undo'));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Redo')).toBeDisabled();
  });
});
