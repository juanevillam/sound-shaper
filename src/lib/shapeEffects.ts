/**
 * The graded add-ons the Shape inspector lists as tiles after the Equalizer —
 * each stacks on any Style. In the sheet's order, which is also the summary's.
 */
export const SHAPE_EFFECTS = [
  'echo',
  'reverb',
  'bassBoost',
  'eightD',
  'nextRoom',
] as const;
export type ShapeEffect = (typeof SHAPE_EFFECTS)[number];

export const isShapeEffect = (value: unknown): value is ShapeEffect =>
  (SHAPE_EFFECTS as readonly unknown[]).includes(value);
