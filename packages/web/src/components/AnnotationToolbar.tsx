import React from 'react';
import {
  Hand,
  Search,
  Pencil,
  Highlighter,
  PenTool,
  Eraser,
  Undo2,
  Redo2,
  Trash2,
} from 'lucide-react';
import type { AnnotationTool } from '@localpaper/shared';

export type ActiveTool = 'read' | 'magnifier' | AnnotationTool | 'eraser';

export interface ToolState {
  tool: ActiveTool;
  color: string;
  width: number;
  opacity: number;
  magnifierZoom?: number;
  magnifierRadius?: number;
}

const MARKER_COLORS = ['#f7df4c', '#8de0a8', '#f5a3b7', '#8cc9f5', '#cba8f5'];
const INK_COLORS = ['#2b2a29', '#1e325c', '#7a2021', '#21543d', '#6b4226'];
const DARK_INK_COLORS = ['#e8e4da', '#f3c677', '#8cc9f5', '#f5a3b7', '#8de0a8'];

interface AnnotationToolbarProps {
  state: ToolState;
  canUndo: boolean;
  canRedo: boolean;
  canClear?: boolean;
  isDarkPaper?: boolean;
  onChange: (next: ToolState) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClearPage: () => void;
}

export const AnnotationToolbar: React.FC<AnnotationToolbarProps> = ({
  state,
  canUndo,
  canRedo,
  canClear = true,
  isDarkPaper = false,
  onChange,
  onUndo,
  onRedo,
  onClearPage,
}) => {
  const selectTool = (tool: ActiveTool) => {
    if (tool === 'pencil') {
      onChange({
        tool,
        color: isDarkPaper ? '#e8e4da' : '#2b2a29',
        width: 2.5,
        opacity: 0.85,
      });
    } else if (tool === 'marker') {
      onChange({ tool, color: '#f7df4c', width: 22, opacity: 0.48 });
    } else if (tool === 'pen') {
      onChange({
        tool,
        color: isDarkPaper ? '#8cc9f5' : '#1e325c',
        width: 3.2,
        opacity: 0.95,
      });
    } else if (tool === 'magnifier') {
      onChange({
        ...state,
        tool,
        magnifierZoom: state.magnifierZoom ?? 2.2,
        magnifierRadius: state.magnifierRadius ?? 95,
      });
    } else {
      onChange({ ...state, tool });
    }
  };

  const swatches =
    state.tool === 'marker'
      ? MARKER_COLORS
      : isDarkPaper
        ? DARK_INK_COLORS
        : INK_COLORS;
  const showDrawingControls =
    state.tool === 'pencil' || state.tool === 'marker' || state.tool === 'pen';

  return (
    <div className="lp-annot-bar" role="toolbar" aria-label="Annotation Tools">
      <button
        className={`lp-tool-btn ${state.tool === 'read' ? 'active' : ''}`}
        onClick={() => selectTool('read')}
        title="Read & Scroll"
        aria-label="Read Mode"
      >
        <Hand size={17} />
      </button>
      <button
        className={`lp-tool-btn ${state.tool === 'magnifier' ? 'active' : ''}`}
        onClick={() => selectTool('magnifier')}
        title="Magnifier Lens"
        aria-label="Magnifier"
      >
        <Search size={17} />
      </button>
      <button
        className={`lp-tool-btn ${state.tool === 'pencil' ? 'active' : ''}`}
        onClick={() => selectTool('pencil')}
        title="Graphite Pencil"
        aria-label="Pencil"
      >
        <Pencil size={17} />
      </button>
      <button
        className={`lp-tool-btn ${state.tool === 'marker' ? 'active' : ''}`}
        onClick={() => selectTool('marker')}
        title="Highlighter Marker"
        aria-label="Marker"
      >
        <Highlighter size={17} />
      </button>
      <button
        className={`lp-tool-btn ${state.tool === 'pen' ? 'active' : ''}`}
        onClick={() => selectTool('pen')}
        title="Fountain Pen"
        aria-label="Pen"
      >
        <PenTool size={17} />
      </button>
      <button
        className={`lp-tool-btn ${state.tool === 'eraser' ? 'active' : ''}`}
        onClick={() => selectTool('eraser')}
        title="Stroke Eraser"
        aria-label="Eraser"
      >
        <Eraser size={17} />
      </button>

      {showDrawingControls && (
        <>
          <span className="lp-divider-v" />
          <div className="lp-color-row">
            {swatches.map((hex) => (
              <button
                key={hex}
                className={`lp-color-dot ${state.color === hex ? 'active' : ''}`}
                style={{ background: hex }}
                onClick={() => onChange({ ...state, color: hex })}
                aria-label={`Color ${hex}`}
              />
            ))}
          </div>
          <input
            type="range"
            className="lp-width-slider"
            aria-label="Stroke Width"
            min={state.tool === 'marker' ? 10 : 1}
            max={state.tool === 'marker' ? 44 : 12}
            step={0.5}
            value={state.width}
            onChange={(e) => onChange({ ...state, width: Number(e.target.value) })}
          />
        </>
      )}

      {state.tool === 'magnifier' && (
        <>
          <span className="lp-divider-v" />
          <input
            type="range"
            className="lp-width-slider"
            aria-label="Magnifier Zoom"
            title={`Zoom: ${(state.magnifierZoom ?? 2.2).toFixed(1)}×`}
            min={1.4}
            max={3.6}
            step={0.2}
            value={state.magnifierZoom ?? 2.2}
            onChange={(e) => onChange({ ...state, magnifierZoom: Number(e.target.value) })}
          />
          <input
            type="range"
            className="lp-width-slider"
            aria-label="Magnifier Radius"
            title={`Radius: ${state.magnifierRadius ?? 95}px`}
            min={65}
            max={145}
            step={5}
            value={state.magnifierRadius ?? 95}
            onChange={(e) => onChange({ ...state, magnifierRadius: Number(e.target.value) })}
          />
        </>
      )}

      <span className="lp-divider-v" />
      <button
        className="lp-tool-btn"
        onClick={onUndo}
        disabled={!canUndo}
        title="Undo (Ctrl+Z)"
        aria-label="Undo"
      >
        <Undo2 size={16} />
      </button>
      <button
        className="lp-tool-btn"
        onClick={onRedo}
        disabled={!canRedo}
        title="Redo (Ctrl+Y)"
        aria-label="Redo"
      >
        <Redo2 size={16} />
      </button>
      <button
        className="lp-tool-btn"
        onClick={onClearPage}
        disabled={!canClear}
        title="Clear spread annotations"
        aria-label="Clear annotations"
      >
        <Trash2 size={16} />
      </button>
    </div>
  );
};
