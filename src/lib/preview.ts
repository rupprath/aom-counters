/**
 * Plain-browser preview (`npm run dev` opened in a browser, not in Tauri).
 *
 * There is no backend there: no settings file, no OS window to size, no app
 * version to check for updates. This module stands in for those so every
 * screen can still be looked at — the app is drawn in a frame the size of the
 * real window, scaled with CSS zoom — and so a state can be opened directly
 * from the address bar:
 *
 *   http://localhost:1420/?you=freyr&opp=hades&view=expanded&theme=dark&size=125&update=1.2.0
 *
 *   you, opp   god ids — start in the strip for this matchup
 *   view       collapsed | default | expanded
 *   theme      light | dark | system
 *   size       auto | 100 | 125 | 150 | 175 | 200
 *   update     pretend this version is available
 *
 * Nothing here runs in the installed app.
 */

import type { CSSProperties } from 'react';
import type { SizeSetting, UserSettings } from '../data/schema';
import { SETTINGS_SCHEMA_VERSION, parseSettings } from '../data/settings';
import { autoScale, fitFootprint, scaleFor } from './size';
import { isTauri } from './tauri';
import type { WindowInfo, WindowMode } from './tauri';
import { RELEASES_URL } from './updateCheck';
import type { UpdateInfo } from './updateCheck';

function query(): URLSearchParams | null {
  if (isTauri || typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search);
}

/** The work area the preview pretends to be on: the browser's own screen. */
function workArea(): { width: number; height: number } {
  return { width: window.screen.availWidth, height: window.screen.availHeight };
}

/** Settings named in the address bar, or null when there are none. */
export function previewSettings(): UserSettings | null {
  const params = query();
  if (!params || [...params.keys()].length === 0) return null;
  const size = params.get('size');
  // Through the real parser, so a mistyped value falls back like a bad file.
  return parseSettings(
    JSON.stringify({
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      theme: params.get('theme'),
      size: size === null || size === 'auto' ? size : Number(size),
      lastPlayerGod: params.get('you'),
      lastOpponentGod: params.get('opp'),
      lastFootprintState: params.get('view'),
      pinsByOpponentGod: {},
    }),
  );
}

/** A pretend newer release, when the address bar asks for one. */
export function previewUpdate(): UpdateInfo | null {
  const latest = query()?.get('update');
  if (!latest) return null;
  return { latest, current: __APP_VERSION__, releaseUrl: RELEASES_URL };
}

/** What the backend would report for this size on the browser's screen. */
export function previewWindowInfo(size: SizeSetting): WindowInfo {
  const { width, height } = workArea();
  return {
    scalePercent: Math.round(scaleFor(size, width, height) * 100),
    autoPercent: Math.round(autoScale(width, height) * 100),
  };
}

/**
 * The stand-in for the OS window: a box the size of the footprint (clamped to
 * the screen like the real window), with the size applied as CSS zoom.
 */
export function previewFrameStyle(mode: WindowMode, scalePercent: number): CSSProperties {
  const scale = scalePercent / 100;
  const { width, height } = workArea();
  return { ...fitFootprint(mode, scale, width, height), zoom: scale };
}
