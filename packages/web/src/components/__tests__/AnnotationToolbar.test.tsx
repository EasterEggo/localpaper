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

  it('switches pencil/pen defaults and swatches to light ink when isDarkPaper is true and disables Clear when canClear is false', () => {
    const onChange = vi.fn();
    render(
      <AnnotationToolbar
        state={{ ...initial, tool: 'pencil', color: '#e8e4da' }}
        canUndo={false}
        canRedo={false}
        canClear={false}
        isDarkPaper={true}
        onChange={onChange}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        onClearPage={vi.fn()}
      />
    );

    expect(screen.getByLabelText('Color #e8e4da')).toBeInTheDocument();
    expect(screen.getByLabelText('Color #8cc9f5')).toBeInTheDocument();
    expect(screen.getByLabelText('Clear annotations')).toBeDisabled();

    fireEvent.click(screen.getByLabelText('Pencil'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'pencil', color: '#e8e4da' })
    );

    fireEvent.click(screen.getByLabelText('Pen'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ tool: 'pen', color: '#8cc9f5' })
    );
  });

  it('selects Magnifier tool and exposes zoom and radius controls', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <AnnotationToolbar
        state={initial}
        canUndo={false}
        canRedo={false}
        onChange={onChange}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        onClearPage={vi.fn()}
      />
    );

    fireEvent.click(screen.getByLabelText('Magnifier'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ tool: 'magnifier' }));

    rerender(
      <AnnotationToolbar
        state={{ ...initial, tool: 'magnifier', magnifierZoom: 2.2, magnifierRadius: 95 }}
        canUndo={false}
        canRedo={false}
        onChange={onChange}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        onClearPage={vi.fn()}
      />
    );

    const zoomSlider = screen.getByLabelText('Magnifier Zoom');
    fireEvent.change(zoomSlider, { target: { value: '3.0' } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ magnifierZoom: 3.0 }));
  });
});
