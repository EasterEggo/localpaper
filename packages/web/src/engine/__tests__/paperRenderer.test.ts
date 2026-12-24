import { describe, it, expect } from 'vitest';
import { DEFAULT_READER_SETTINGS } from '@localpaper/shared';
import {
  resolvePaperColors,
  mulberry32,
  invertPdfPixelForDarkPaper,
} from '../paperRenderer.js';
import { AnnotationHistory } from '../annotationStore.js';

describe('Paper Renderer Helpers', () => {
  it('resolves preset paper and ink colors accurately', () => {
    const ivory = resolvePaperColors({ ...DEFAULT_READER_SETTINGS, paperColor: 'ivory' });
    expect(ivory.paperHex).toBe('#f6f1e3');
    expect(ivory.inkHex).toBe('#241e18');

    const night = resolvePaperColors({ ...DEFAULT_READER_SETTINGS, paperColor: 'night' });
    expect(night.paperHex).toBe('#212227');
    expect(night.inkHex).toBe('#dedad0');
  });

  it('computes contrasting ink color automatically for custom paper hex', () => {
    const darkCustom = resolvePaperColors({
      ...DEFAULT_READER_SETTINGS,
      paperColor: 'custom',
      customPaperHex: '#181818',
    });
    expect(darkCustom.inkHex).toBe('#e8e4da');

    const lightCustom = resolvePaperColors({
      ...DEFAULT_READER_SETTINGS,
      paperColor: 'custom',
      customPaperHex: '#fff5e4',
    });
    expect(lightCustom.inkHex).toBe('#241e18');
  });

  it('generates deterministic pseudo-random numbers for seeded aging/foxing', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('invertPdfPixelForDarkPaper maps white to black, black to ink, and preserves chromatic hue', () => {
    // Night Slate ink #dedad0 => (222, 218, 208)
    expect(invertPdfPixelForDarkPaper(255, 255, 255, 222, 218, 208)).toEqual([0, 0, 0]);
    expect(invertPdfPixelForDarkPaper(0, 0, 0, 222, 218, 208)).toEqual([222, 218, 208]);

    // Chromatic red pixel with white ink: red channel must stay strictly dominant over green & blue
    const [r, g, b] = invertPdfPixelForDarkPaper(210, 30, 30, 255, 255, 255);
    expect(r).toBeGreaterThan(g);
    expect(r).toBeGreaterThan(b);
    expect(g).toBe(b);
  });
});

describe('AnnotationHistory (Undo / Redo / Eraser)', () => {
  it('supports adding strokes, undoing, redoing, and erasing by hit test', () => {
    const history = new AnnotationHistory([]);
    history.push([
      {
        id: 's1',
        tool: 'pencil',
        color: '#222222',
        width: 2,
        opacity: 0.85,
        points: [
          { x: 0.1, y: 0.1 },
          { x: 0.4, y: 0.1 },
        ],
      },
    ]);
    expect(history.current).toHaveLength(1);
    expect(history.canUndo).toBe(true);

    history.undo();
    expect(history.current).toHaveLength(0);
    expect(history.canRedo).toBe(true);

    history.redo();
    expect(history.current).toHaveLength(1);

    const erased = history.eraseAt({ x: 0.25, y: 0.1 }, 0.03);
    expect(erased).toBe(true);
    expect(history.current).toHaveLength(0);

    history.undo();
    expect(history.current).toHaveLength(1);
  });
});
