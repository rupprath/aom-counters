/**
 * UI size — the footprints at 100% and the Auto rule.
 *
 * In the installed app the Rust side owns all of this (`src-tauri/src/
 * layout.rs`): it knows which monitor the window is on, sets the webview zoom
 * and resizes the window in one step. This module is the same arithmetic for
 * the plain-browser preview, where there is no Rust — the two are kept in step
 * by asserting the same table of expected values in both test suites.
 */

import type { SizeSetting } from '../data/schema';
import type { WindowMode } from './tauri';

/** The fixed sizes offered next to Auto, in percent. */
export const SIZE_STEPS = [100, 125, 150, 175, 200] as const;

/** Window footprints at 100%, in logical (CSS) pixels. */
export const FOOTPRINTS: Record<WindowMode, { width: number; height: number }> = {
  setup: { width: 400, height: 660 },
  collapsed: { width: 84, height: 84 },
  default: { width: 940, height: 262 },
  expanded: { width: 1300, height: 262 },
};

const MIN_SCALE = 1;
const MAX_SCALE = 2;
const SCALE_STEP = 0.25;
/** Auto picks 100% for a work area this tall and grows from there. */
const AUTO_REFERENCE_HEIGHT = 1040;
/** Auto never lets the default strip take more than this share of the width. */
const AUTO_MAX_WIDTH_SHARE = 0.9;

/**
 * The Auto size, as a scale (1, 1.25 … 2), for a monitor whose work area is
 * `workWidth` x `workHeight` logical pixels: height / 1040 rounded down to a
 * 0.25 step and kept within 1–2, then stepped down while the default strip
 * would be wider than 90% of the work area.
 */
export function autoScale(workWidth: number, workHeight: number): number {
  const steps = Math.floor(workHeight / AUTO_REFERENCE_HEIGHT / SCALE_STEP + 1e-9);
  let scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, steps * SCALE_STEP));
  while (
    scale > MIN_SCALE &&
    FOOTPRINTS.default.width * scale > workWidth * AUTO_MAX_WIDTH_SHARE
  ) {
    scale -= SCALE_STEP;
  }
  return scale;
}

/** The scale a size setting works out to on a given work area. */
export function scaleFor(size: SizeSetting, workWidth: number, workHeight: number): number {
  return size === 'auto' ? autoScale(workWidth, workHeight) : size / 100;
}

/**
 * The size of a footprint's window, in CSS pixels BEFORE scaling, on a work
 * area of the given size: the footprint itself, or less when footprint x scale
 * would not fit — the window is clamped and its content scrolls.
 */
export function fitFootprint(
  mode: WindowMode,
  scale: number,
  workWidth: number,
  workHeight: number,
): { width: number; height: number } {
  const base = FOOTPRINTS[mode];
  return {
    width: Math.min(base.width, workWidth / scale),
    height: Math.min(base.height, workHeight / scale),
  };
}
