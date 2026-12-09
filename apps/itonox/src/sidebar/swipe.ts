/**
 * Pure math for the trackpad swipe between spaces. A horizontal wheel
 * gesture drags the strip of space pages 1:1 with the fingers; when it ends
 * the strip snaps to a neighbour or springs back.
 *
 * `offset` is how far the strip is dragged from the active page, in pixels:
 * positive reveals the previous space (fingers moved right), negative the
 * next one.
 */

/** Pull past the first or last page feels heavier and caps at a fraction of the width. */
const RUBBER_RESISTANCE = 0.55;
const RUBBER_LIMIT = 0.32;

/** Dragged more than this share of the width to commit to the neighbour. */
export const SNAP_FRACTION = 0.25;
/** A flick faster than this (px/ms) commits after a short drag. */
export const FLICK_VELOCITY = 0.45;
/** The shortest drag (px) a flick can commit from. */
export const FLICK_MIN_DISTANCE = 24;

/** iOS-style rubber band: ever less movement per pixel, never beyond `limit`. */
export function rubberBand(distance: number, limit: number) {
  if (limit <= 0) return 0;
  const sign = Math.sign(distance);
  const x = Math.abs(distance);
  return sign * (1 - 1 / ((x * RUBBER_RESISTANCE) / limit + 1)) * limit;
}

/**
 * The strip offset for a raw finger travel. Between pages it follows the
 * fingers 1:1 (never more than one page away); past the first or last page it
 * rubber-bands.
 */
export function swipeOffset(
  raw: number,
  index: number,
  count: number,
  width: number,
) {
  if (width <= 0 || count <= 1) return 0;
  const hasPrevious = index > 0;
  const hasNext = index < count - 1;
  if (raw > 0) {
    return hasPrevious
      ? Math.min(raw, width)
      : rubberBand(raw, width * RUBBER_LIMIT);
  }
  if (raw < 0) {
    return hasNext
      ? Math.max(raw, -width)
      : rubberBand(raw, width * RUBBER_LIMIT);
  }
  return 0;
}

/**
 * Where a released gesture goes: -1 for the previous space, 1 for the next,
 * 0 to spring back. `velocity` is in px/ms with the same sign as `offset`.
 */
export function settleTarget(
  offset: number,
  velocity: number,
  index: number,
  count: number,
  width: number,
): -1 | 0 | 1 {
  if (width <= 0) return 0;
  const direction = offset > 0 ? -1 : offset < 0 ? 1 : 0;
  if (!direction) return 0;
  const target = index + direction;
  if (target < 0 || target >= count) return 0;
  const distance = Math.abs(offset);
  const flicked =
    Math.abs(velocity) >= FLICK_VELOCITY &&
    Math.sign(velocity) === Math.sign(offset) &&
    distance >= FLICK_MIN_DISTANCE;
  return distance >= width * SNAP_FRACTION || flicked ? direction : 0;
}

/** Share of the way to the neighbour, 0 to 1, for crossfading the window tint. */
export function swipeProgress(offset: number, width: number) {
  if (width <= 0) return 0;
  return Math.min(1, Math.abs(offset) / width);
}

/** The shortest way around the hue circle from `from` to `to`, blended by `t`. */
export function blendHue(from: number, to: number, t: number) {
  const delta = ((((to - from) % 360) + 540) % 360) - 180;
  return (from + delta * t + 360) % 360;
}

export function blendTint(
  from: { h: number; c: number },
  to: { h: number; c: number },
  t: number,
) {
  return {
    h: blendHue(from.h, to.h, t),
    c: from.c + (to.c - from.c) * t,
  };
}

export type WheelSample = { time: number; dx: number };

/**
 * Finger velocity in px/ms (positive = fingers moving right) from the wheel
 * deltas of the last `window` milliseconds. Wheel deltas are the opposite of
 * finger travel, hence the sign flip.
 */
export function swipeVelocity(samples: readonly WheelSample[], now: number, window = 90) {
  const recent = samples.filter((sample) => now - sample.time <= window);
  if (recent.length < 2) return 0;
  const first = recent[0]!;
  const span = Math.max(now - first.time, 16);
  return -recent.reduce((sum, sample) => sum + sample.dx, 0) / span;
}
