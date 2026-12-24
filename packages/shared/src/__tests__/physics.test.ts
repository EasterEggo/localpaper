import { describe, it, expect } from 'vitest';
import {
  computeWeightProperties,
  computePageCurlVertex,
  computeScrollTurnStep,
  computeTurnDurationMs,
  evaluateWheelTurnIntent,
  hitTestStroke,
  snapMarkerToTextLines,
  type TextLineBox,
} from '../physics.js';
import type { AnnotationStroke } from '../schemas.js';

describe('Paper Weight Physics (computeWeightProperties)', () => {
  it('increases stiffness and thickness monotonically with GSM', () => {
    const bible = computeWeightProperties(55);
    const novel = computeWeightProperties(90);
    const archival = computeWeightProperties(140);
    const card = computeWeightProperties(200);

    expect(bible.stiffness).toBeLessThan(novel.stiffness);
    expect(novel.stiffness).toBeLessThan(archival.stiffness);
    expect(archival.stiffness).toBeLessThan(card.stiffness);

    expect(bible.sheetThicknessMm).toBeLessThan(card.sheetThicknessMm);
  });

  it('decreases show-through opacity as GSM increases', () => {
    const thin = computeWeightProperties(50);
    const medium = computeWeightProperties(100);
    const heavy = computeWeightProperties(200);

    expect(thin.showThroughOpacity).toBeGreaterThan(medium.showThroughOpacity);
    expect(medium.showThroughOpacity).toBeGreaterThan(heavy.showThroughOpacity);
    expect(thin.showThroughOpacity).toBeLessThanOrEqual(0.22);
    expect(heavy.showThroughOpacity).toBeGreaterThanOrEqual(0);
  });

  it('clamps GSM values outside [50, 200]', () => {
    expect(computeWeightProperties(10)).toEqual(computeWeightProperties(50));
    expect(computeWeightProperties(500)).toEqual(computeWeightProperties(200));
  });
});

describe('3D Page Curl Deformation (computePageCurlVertex)', () => {
  const PAGE_W = 1.0;
  const PAGE_H = 1.4;

  it('keeps spine edge (u=0) anchored at x=0 across the entire turn', () => {
    for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
      const pt = computePageCurlVertex(0, 0.5, progress, 90, PAGE_W, PAGE_H);
      expect(pt.x).toBeCloseTo(0, 4);
      expect(pt.z).toBeCloseTo(0, 4);
    }
  });

  it('lies flat on the right side at progress=0 and on the left side at progress=1', () => {
    const rightOuter = computePageCurlVertex(1, 0.5, 0, 90, PAGE_W, PAGE_H);
    expect(rightOuter.x).toBeCloseTo(PAGE_W, 3);
    expect(rightOuter.z).toBeCloseTo(0, 3);

    const leftOuter = computePageCurlVertex(1, 0.5, 1, 90, PAGE_W, PAGE_H);
    expect(leftOuter.x).toBeCloseTo(-PAGE_W, 3);
    expect(leftOuter.z).toBeCloseTo(0, 3);
  });

  it('lifts the page in +Z above the book surface at mid-turn (progress=0.5)', () => {
    const mid = computePageCurlVertex(0.8, 0.5, 0.5, 90, PAGE_W, PAGE_H);
    expect(mid.z).toBeGreaterThan(0.2);
  });

  it('produces a different curl profile for light (55g) vs heavy (190g) paper', () => {
    const lightPt = computePageCurlVertex(0.9, 0.2, 0.4, 55, PAGE_W, PAGE_H);
    const heavyPt = computePageCurlVertex(0.9, 0.2, 0.4, 190, PAGE_W, PAGE_H);
    const dist = Math.hypot(lightPt.x - heavyPt.x, lightPt.y - heavyPt.y, lightPt.z - heavyPt.z);
    expect(dist).toBeGreaterThan(0.01);
  });
});

describe('Scroll-to-Turn Physics (computeScrollTurnStep)', () => {
  it('advances turn progress forward on positive wheel delta and backward on negative', () => {
    const fwd = computeScrollTurnStep(0, 120, 90);
    expect(fwd.progress).toBeGreaterThan(0);

    const back = computeScrollTurnStep(0, -120, 90);
    expect(back.progress).toBeLessThan(0);
  });

  it('triggers pageTurn=+1 when progress crosses +1 and wraps residual progress', () => {
    const res = computeScrollTurnStep(0.9, 240, 90);
    expect(res.pageDelta).toBe(1);
    expect(res.progress).toBeGreaterThanOrEqual(0);
    expect(res.progress).toBeLessThan(1);
  });

  it('triggers pageTurn=-1 when progress crosses -1', () => {
    const res = computeScrollTurnStep(-0.9, -240, 90);
    expect(res.pageDelta).toBe(-1);
    expect(res.progress).toBeLessThanOrEqual(0);
    expect(res.progress).toBeGreaterThan(-1);
  });

  it('turns slightly slower for heavier cardstock than light paper for the same wheel delta', () => {
    const light = computeScrollTurnStep(0, 100, 55);
    const heavy = computeScrollTurnStep(0, 100, 190);
    expect(light.progress).toBeGreaterThan(heavy.progress);
  });

  it('triggers an immediate page turn on a single standard mouse wheel notch (deltaY=100)', () => {
    const fwd = evaluateWheelTurnIntent(0, 100);
    expect(fwd.turnDirection).toBe(1);
    expect(fwd.remainingDelta).toBe(0);

    const back = evaluateWheelTurnIntent(0, -100);
    expect(back.turnDirection).toBe(-1);
    expect(back.remainingDelta).toBe(0);
  });

  it('accumulates small trackpad deltas until threshold and resets on direction reversal', () => {
    const s1 = evaluateWheelTurnIntent(0, 20);
    expect(s1.turnDirection).toBe(0);
    expect(s1.remainingDelta).toBe(20);

    const s2 = evaluateWheelTurnIntent(s1.remainingDelta, 20);
    expect(s2.turnDirection).toBe(1);
    expect(s2.remainingDelta).toBe(0);

    // Direction reversal discards opposite residual
    const rev = evaluateWheelTurnIntent(25, -15);
    expect(rev.turnDirection).toBe(0);
    expect(rev.remainingDelta).toBe(-15);
  });

  it('computes tactile turn duration scaling smoothly with paper GSM', () => {
    const lightMs = computeTurnDurationMs(55);
    const heavyMs = computeTurnDurationMs(190);
    expect(lightMs).toBeGreaterThanOrEqual(260);
    expect(heavyMs).toBeGreaterThan(lightMs);
    expect(heavyMs).toBeLessThanOrEqual(460);
  });
});

describe('Annotation Stroke Hit-Testing (hitTestStroke)', () => {
  const stroke: AnnotationStroke = {
    id: 's1',
    tool: 'pencil',
    color: '#333333',
    width: 3,
    opacity: 0.85,
    points: [
      { x: 0.2, y: 0.2 },
      { x: 0.6, y: 0.2 },
    ],
  };

  it('returns true when eraser point is near a stroke segment', () => {
    expect(hitTestStroke(stroke, { x: 0.4, y: 0.21 }, 0.02)).toBe(true);
  });

  it('returns false when eraser point is far from the stroke', () => {
    expect(hitTestStroke(stroke, { x: 0.4, y: 0.5 }, 0.02)).toBe(false);
  });

  it('handles single-point dot strokes', () => {
    const dot: AnnotationStroke = {
      ...stroke,
      points: [{ x: 0.5, y: 0.5 }],
    };
    expect(hitTestStroke(dot, { x: 0.51, y: 0.5 }, 0.02)).toBe(true);
    expect(hitTestStroke(dot, { x: 0.8, y: 0.8 }, 0.02)).toBe(false);
  });
});

describe('OCR / Text-Snapping Marker Highlighter (snapMarkerToTextLines)', () => {
  const lines: TextLineBox[] = [
    { x: 0.1, y: 0.2, width: 0.75, height: 0.028, text: 'First line of OCR text' },
    { x: 0.1, y: 0.24, width: 0.8, height: 0.028, text: 'Second line of OCR text' },
    { x: 0.1, y: 0.28, width: 0.65, height: 0.028, text: 'Third line ending here' },
  ];

  it('snaps a single-line drag cleanly to that text line vertical center and clamped X range', () => {
    const segs = snapMarkerToTextLines({ x: 0.2, y: 0.21 }, { x: 0.6, y: 0.215 }, lines);
    expect(segs).toHaveLength(1);
    expect(segs[0].x1).toBeCloseTo(0.2, 3);
    expect(segs[0].x2).toBeCloseTo(0.6, 3);
    expect(segs[0].y).toBeCloseTo(0.214, 3);
  });

  it('snaps a multi-line drag across 3 lines like a real text highlighter', () => {
    const segs = snapMarkerToTextLines({ x: 0.3, y: 0.21 }, { x: 0.5, y: 0.29 }, lines);
    expect(segs).toHaveLength(3);
    // Line 1: 0.3 -> end of line 1 (0.85)
    expect(segs[0].x1).toBeCloseTo(0.3, 3);
    expect(segs[0].x2).toBeCloseTo(0.85, 3);
    // Line 2: full line (0.1 -> 0.9)
    expect(segs[1].x1).toBeCloseTo(0.1, 3);
    expect(segs[1].x2).toBeCloseTo(0.9, 3);
    // Line 3: start of line 3 (0.1) -> 0.5
    expect(segs[2].x1).toBeCloseTo(0.1, 3);
    expect(segs[2].x2).toBeCloseTo(0.5, 3);
  });

  it('returns empty array when dragging over blank margin so caller can fall back to freehand', () => {
    const segs = snapMarkerToTextLines({ x: 0.1, y: 0.8 }, { x: 0.5, y: 0.82 }, lines);
    expect(segs).toHaveLength(0);
  });
});
