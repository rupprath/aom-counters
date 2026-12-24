import { describe, expect, it } from 'vitest';
import { FOOTPRINTS, SIZE_STEPS, autoScale, fitFootprint, scaleFor } from './size';

describe('FOOTPRINTS', () => {
  it('are the approved 100% window sizes', () => {
    expect(FOOTPRINTS.setup).toEqual({ width: 400, height: 660 });
    expect(FOOTPRINTS.collapsed).toEqual({ width: 84, height: 84 });
    expect(FOOTPRINTS.default).toEqual({ width: 940, height: 262 });
    expect(FOOTPRINTS.expanded).toEqual({ width: 1300, height: 262 });
  });
});

describe('autoScale', () => {
  // The same table is asserted in src-tauri/src/layout.rs.
  it('matches the approved table for full screens', () => {
    expect(autoScale(1280, 720)).toBe(1);
    expect(autoScale(1366, 768)).toBe(1);
    expect(autoScale(1920, 1080)).toBe(1);
    expect(autoScale(2560, 1440)).toBe(1.25);
    expect(autoScale(5120, 1440)).toBe(1.25);
    expect(autoScale(3840, 2160)).toBe(2);
  });

  it('matches the approved table with a 48px taskbar taken off', () => {
    expect(autoScale(1280, 672)).toBe(1);
    expect(autoScale(1366, 720)).toBe(1);
    expect(autoScale(1920, 1032)).toBe(1);
    expect(autoScale(2560, 1392)).toBe(1.25);
    expect(autoScale(5120, 1392)).toBe(1.25);
    expect(autoScale(3840, 2112)).toBe(2);
  });

  it('rounds down to a quarter step and stays within 100%–200%', () => {
    expect(autoScale(4000, 1040)).toBe(1);
    expect(autoScale(4000, 1299)).toBe(1);
    expect(autoScale(4000, 1300)).toBe(1.25);
    expect(autoScale(4000, 1560)).toBe(1.5);
    expect(autoScale(4000, 1820)).toBe(1.75);
    expect(autoScale(4000, 2080)).toBe(2);
    expect(autoScale(8000, 4320)).toBe(2);
    expect(autoScale(800, 400)).toBe(1);
  });

  it('steps down while the default strip is wider than 90% of the work area', () => {
    // A portrait monitor: its height alone would give 175%.
    expect(autoScale(1080, 1872)).toBe(1);
    // 940 x 1.5 = 1410 fits within 90% of 1600 (1440); 1.75 does not.
    expect(autoScale(1600, 2000)).toBe(1.5);
    // Never below 100%, even when the strip cannot fit at all.
    expect(autoScale(900, 2000)).toBe(1);
  });
});

describe('scaleFor', () => {
  it('uses the Auto rule for auto', () => {
    expect(scaleFor('auto', 2560, 1392)).toBe(1.25);
    expect(scaleFor('auto', 1366, 720)).toBe(1);
  });

  it('uses the chosen percentage for a fixed size, whatever the screen', () => {
    for (const step of SIZE_STEPS) {
      expect(scaleFor(step, 1366, 720)).toBe(step / 100);
      expect(scaleFor(step, 3840, 2112)).toBe(step / 100);
    }
  });
});

describe('fitFootprint', () => {
  it('keeps the full footprint when it fits', () => {
    expect(fitFootprint('default', 1.25, 2560, 1392)).toEqual({ width: 940, height: 262 });
    expect(fitFootprint('setup', 1, 1280, 672)).toEqual({ width: 400, height: 660 });
  });

  it('clamps a window that would be larger than the work area', () => {
    // 200% on a 1366x768 laptop: the expanded strip is 2600 wide unclamped.
    const strip = fitFootprint('expanded', 2, 1366, 720);
    expect(strip.width * 2).toBe(1366);
    expect(strip.height).toBe(262);
    // ...and setup is 1320 tall unclamped.
    const setup = fitFootprint('setup', 2, 1366, 720);
    expect(setup.width).toBe(400);
    expect(setup.height * 2).toBe(720);
  });

  it('never exceeds the work area at any size on common screens', () => {
    const screens: Array<[number, number]> = [
      [1280, 672],
      [1366, 720],
      [1920, 1032],
      [2560, 1392],
      [5120, 1392],
      [3840, 2112],
    ];
    for (const [w, h] of screens) {
      for (const size of ['auto', ...SIZE_STEPS] as const) {
        const scale = scaleFor(size, w, h);
        for (const mode of ['setup', 'collapsed', 'default', 'expanded'] as const) {
          const fitted = fitFootprint(mode, scale, w, h);
          expect(fitted.width * scale).toBeLessThanOrEqual(w + 1e-6);
          expect(fitted.height * scale).toBeLessThanOrEqual(h + 1e-6);
        }
      }
    }
  });
});
