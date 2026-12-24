import { hitTestStroke, type AnnotationStroke, type StrokePoint } from '@localpaper/shared';

export class AnnotationHistory {
  private past: AnnotationStroke[][] = [];
  private present: AnnotationStroke[];
  private future: AnnotationStroke[][] = [];

  constructor(initial: AnnotationStroke[] = []) {
    this.present = [...initial];
  }

  get current(): AnnotationStroke[] {
    return this.present;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  reset(strokes: AnnotationStroke[]): void {
    this.past = [];
    this.present = [...strokes];
    this.future = [];
  }

  push(next: AnnotationStroke[]): void {
    this.past.push(this.present);
    if (this.past.length > 60) this.past.shift();
    this.present = [...next];
    this.future = [];
  }

  addStroke(stroke: AnnotationStroke): AnnotationStroke[] {
    this.push([...this.present, stroke]);
    return this.present;
  }

  eraseAt(point: Pick<StrokePoint, 'x' | 'y'>, radius = 0.025): boolean {
    const remaining = this.present.filter((s) => !hitTestStroke(s, point, radius));
    if (remaining.length === this.present.length) return false;
    this.push(remaining);
    return true;
  }

  clear(): void {
    if (this.present.length === 0) return;
    this.push([]);
  }

  undo(): AnnotationStroke[] {
    const prev = this.past.pop();
    if (!prev) return this.present;
    this.future.push(this.present);
    this.present = prev;
    return this.present;
  }

  redo(): AnnotationStroke[] {
    const next = this.future.pop();
    if (!next) return this.present;
    this.past.push(this.present);
    this.present = next;
    return this.present;
  }
}
