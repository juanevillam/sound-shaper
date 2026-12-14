/**
 * The four graded effects the Shape sheet lists as rows, each opening the
 * `shaper-effect` sheet. In the sheet's order, which is also the summary's.
 */
export const SHAPE_EFFECTS = [
  'echo',
  'reverb',
  'bassBoost',
  'nextRoom',
] as const;
export type ShapeEffect = (typeof SHAPE_EFFECTS)[number];

export const isShapeEffect = (value: unknown): value is ShapeEffect =>
  (SHAPE_EFFECTS as readonly unknown[]).includes(value);
