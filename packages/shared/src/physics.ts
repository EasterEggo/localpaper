import type { AnnotationStroke, StrokePoint } from './schemas.js';

export interface PaperWeightProperties {
  /** Normalized stiffness [0..1] derived from GSM */
  stiffness: number;
  /** Curl radius factor; heavier paper forms a wider, gentler arc */
  curlRadius: number;
  /** Reverse-page text ghosting opacity [0..0.22] */
  showThroughOpacity: number;
  /** Approximate physical sheet thickness in millimeters */
  sheetThicknessMm: number;
  /** Scroll turn speed multiplier (heavier paper feels weightier) */
  turnResistance: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ScrollTurnResult {
  /** Residual fractional progress in (-1, 1) */
  progress: number;
  /** Whole pages turned (-1, 0, +1, or more on fast scroll) */
  pageDelta: number;
}

const MIN_GSM = 50;
const MAX_GSM = 200;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Derives tactile physical paper properties from paper weight in GSM (50..200).
 * - 50-65g: Bible/onion-skin paper (flexible, noticeable show-through, thin stack)
 * - 80-100g: Standard trade novel paper
 * - 120-150g: Archival / fine press paper
 * - 170-200g: Heavy cardstock (stiff arc, negligible show-through, thick stack)
 */
export function computeWeightProperties(gsm: number): PaperWeightProperties {
  const clamped = clamp(gsm, MIN_GSM, MAX_GSM);
  const t = (clamped - MIN_GSM) / (MAX_GSM - MIN_GSM); // 0..1

  const stiffness = 0.18 + t * 0.77; // 0.18..0.95
  const curlRadius = 0.25 + t * 0.65; // 0.25..0.90
  // Exponential falloff for ink show-through
  const showThroughOpacity = Number((0.18 * Math.pow(1 - t, 1.85)).toFixed(4));
  const sheetThicknessMm = Number((0.055 + t * 0.195).toFixed(4)); // 0.055mm..0.25mm
  const turnResistance = 0.85 + t * 0.45; // 0.85..1.30

  return {
    stiffness,
    curlRadius,
    showThroughOpacity,
    sheetThicknessMm,
    turnResistance,
  };
}

/**
 * Computes 3D coordinates for a vertex on a turning page mesh.
 * - u in [0, 1]: horizontal coordinate from spine (0) to outer fore-edge (1)
 * - v in [0, 1]: vertical coordinate from bottom (0) to top (1)
 * - progress in [0, 1]: 0 = flat on right side, 0.5 = mid-turn arc, 1 = flat on left side
 * - gsm: paper weight (50..200)
 */
export function computePageCurlVertex(
  u: number,
  v: number,
  progress: number,
  gsm: number,
  pageWidth: number,
  pageHeight: number
): Vec3 {
  const p = clamp(progress, 0, 1);
  const uClamped = clamp(u, 0, 1);
  const vClamped = clamp(v, 0, 1);
  const props = computeWeightProperties(gsm);

  // Base hinge angle from 0 (right) to PI (left)
  const baseAngle = p * Math.PI;

  // Mid-turn bell curve (0 at ends, 1 at p = 0.5)
  const arch = Math.sin(baseAngle);

  // Light paper trails more at the outer edge and bends slightly vertically
  const flex = 1 - props.stiffness * 0.65;
  const lagAngle = -arch * flex * 0.55 * Math.pow(uClamped, 1.65);

  // Corner peel twist: lower/upper corners lift slightly ahead of the middle
  const cornerLift = (1 - vClamped) * arch * flex * 0.14 * uClamped;

  const effectiveAngle = clamp(baseAngle + lagAngle + cornerLift, 0, Math.PI);

  // Spine remains strictly anchored at x = 0, z = 0 when u = 0
  const r = uClamped * pageWidth;
  const x = Math.cos(effectiveAngle) * r;

  // Parabolic lift adds realistic paper thickness/loft during the turn
  const loft = Math.sin(effectiveAngle) * r + arch * (1 - props.stiffness * 0.35) * 0.08 * pageWidth * Math.sin(uClamped * Math.PI);
  const z = uClamped === 0 ? 0 : Math.max(0, loft);

  // Subtle vertical droop on very flexible paper mid-turn
  const yCenter = (vClamped - 0.5) * pageHeight;
  const droop = -arch * flex * 0.025 * pageHeight * uClamped * uClamped;
  const y = yCenter + droop;

  return { x, y, z };
}

/**
 * Accumulates scroll wheel delta into page turn progress.
 * Positive wheelDelta scrolls forward (next page); negative scrolls backward.
 */
export function computeScrollTurnStep(
  currentProgress: number,
  wheelDelta: number,
  gsm: number,
  sensitivity = 0.0024
): ScrollTurnResult {
  const props = computeWeightProperties(gsm);
  const delta = (wheelDelta * sensitivity) / props.turnResistance;
  let next = currentProgress + delta;
  let pageDelta = 0;

  while (next >= 1) {
    next -= 1;
    pageDelta += 1;
  }
  while (next <= -1) {
    next += 1;
    pageDelta -= 1;
  }

  return { progress: next, pageDelta };
}

export interface WheelTurnIntent {
  /** -1 = turn backward, 0 = not enough delta yet, +1 = turn forward */
  turnDirection: -1 | 0 | 1;
  /** Residual accumulated delta for subtle trackpad gestures */
  remainingDelta: number;
}

/**
 * Evaluates mouse wheel or trackpad delta so a single standard wheel notch (~100px)
 * immediately triggers 1 smooth page turn, while subtle trackpad deltas accumulate cleanly.
 */
export function evaluateWheelTurnIntent(
  accumulatedDelta: number,
  wheelDelta: number,
  threshold = 36
): WheelTurnIntent {
  if (wheelDelta === 0) {
    return { turnDirection: 0, remainingDelta: accumulatedDelta };
  }
  // Reset residual when user reverses scroll direction
  const base =
    accumulatedDelta !== 0 && Math.sign(accumulatedDelta) !== Math.sign(wheelDelta)
      ? 0
      : accumulatedDelta;
  const sum = base + wheelDelta;

  if (sum >= threshold) {
    return { turnDirection: 1, remainingDelta: 0 };
  }
  if (sum <= -threshold) {
    return { turnDirection: -1, remainingDelta: 0 };
  }
  return { turnDirection: 0, remainingDelta: sum };
}

/**
 * Returns the physical page-turn animation duration in ms based on paper weight (GSM).
 */
export function computeTurnDurationMs(gsm: number): number {
  const props = computeWeightProperties(gsm);
  return Math.round(265 + props.stiffness * 175);
}

function pointToSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Tests whether an eraser point at normalized [0..1] coordinates intersects a stroke.
 */
export function hitTestStroke(
  stroke: AnnotationStroke,
  point: Pick<StrokePoint, 'x' | 'y'>,
  radius: number
): boolean {
  const pts = stroke.points;
  if (pts.length === 0) return false;
  if (pts.length === 1) {
    return Math.hypot(point.x - pts[0].x, point.y - pts[0].y) <= radius;
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const d = pointToSegmentDistance(
      point.x,
      point.y,
      pts[i].x,
      pts[i].y,
      pts[i + 1].x,
      pts[i + 1].y
    );
    if (d <= radius) return true;
  }
  return false;
}

export interface TextLineBox {
  /** Normalized [0..1] left X */
  x: number;
  /** Normalized [0..1] top Y */
  y: number;
  /** Normalized [0..1] width */
  width: number;
  /** Normalized [0..1] height */
  height: number;
  text: string;
}

export interface SnappedHighlightSegment {
  x1: number;
  x2: number;
  /** Vertical center of the highlighted line [0..1] */
  y: number;
  /** Line height [0..1] */
  height: number;
}

/**
 * Snaps a marker drag from start -> end onto OCR or reflowable text line boxes.
 * Returns empty array if no text lines intersect the drag (allowing freehand fallback).
 */
export function snapMarkerToTextLines(
  start: Pick<StrokePoint, 'x' | 'y'>,
  end: Pick<StrokePoint, 'x' | 'y'>,
  lines: TextLineBox[]
): SnappedHighlightSegment[] {
  if (lines.length === 0) return [];

  // Normalize reading order: topPt is earlier in reading flow
  const topFirst = start.y < end.y - 0.012 || (Math.abs(start.y - end.y) <= 0.012 && start.x <= end.x);
  const a = topFirst ? start : end;
  const b = topFirst ? end : start;

  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  const padY = 0.008;

  const matching = lines
    .filter((ln) => ln.y + ln.height + padY >= minY && ln.y - padY <= maxY)
    .sort((l1, l2) => l1.y - l2.y || l1.x - l2.x);

  if (matching.length === 0) return [];

  if (matching.length === 1) {
    const ln = matching[0];
    const lx1 = ln.x;
    const lx2 = ln.x + ln.width;
    const x1 = clamp(Math.min(a.x, b.x), lx1, lx2);
    const x2 = clamp(Math.max(a.x, b.x), lx1, lx2);
    if (x2 - x1 < 0.004) return [];
    return [{ x1, x2, y: ln.y + ln.height * 0.5, height: ln.height }];
  }

  const segments: SnappedHighlightSegment[] = [];
  for (let i = 0; i < matching.length; i++) {
    const ln = matching[i];
    const lx1 = ln.x;
    const lx2 = ln.x + ln.width;
    let x1 = lx1;
    let x2 = lx2;
    if (i === 0) {
      x1 = clamp(a.x, lx1, lx2);
    } else if (i === matching.length - 1) {
      x2 = clamp(b.x, lx1, lx2);
    }
    if (x2 - x1 >= 0.004) {
      segments.push({ x1, x2, y: ln.y + ln.height * 0.5, height: ln.height });
    }
  }
  return segments;
}
