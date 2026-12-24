/**
 * User settings — local persistence of the theme, the UI size, the last-used
 * gods, the last footprint, and per-opponent pins (requirements section 5.7 /
 * DR-19).
 *
 * The settings file (`user-settings.json`) is read and written through thin
 * Tauri commands; all the logic — defaults, validation, schema migration —
 * lives here in the frontend. The file is human-editable JSON, so anything
 * stale or malformed is repaired on load rather than trusted blindly.
 *
 * Window positions are not kept here: the Rust side remembers them in its own
 * `window-state.json` (see `src-tauri/src/window_state.rs`).
 */

import { SIZE_STEPS } from '../lib/size';
import { readSettingsFile, writeSettingsFile } from '../lib/tauri';
import { counterData } from './counterData';
import type {
  FootprintState,
  GodId,
  SizeSetting,
  ThemeSetting,
  UnitId,
  UserSettings,
} from './schema';

/**
 * Current settings schema version (DR-10). Bump when the shape changes, and
 * add the step from the previous version to `MIGRATIONS`.
 *
 *   1 — app 1.0: last gods, last footprint, pins.
 *   2 — app 1.1: adds `theme` and `size`.
 */
export const SETTINGS_SCHEMA_VERSION = 2;

export const DEFAULT_SETTINGS: UserSettings = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  theme: 'light',
  size: 'auto',
  lastPlayerGod: null,
  lastOpponentGod: null,
  lastFootprintState: 'default',
  pinsByOpponentGod: {},
};

type RawSettings = Record<string, unknown>;

/**
 * Schema upgrades, one version at a time: `MIGRATIONS[n]` turns a version-n
 * file into version n + 1. A file several versions old runs through each step
 * in turn, so an upgrade never has to know about more than its own change.
 */
const MIGRATIONS: Record<number, (old: RawSettings) => RawSettings> = {
  // 1 -> 2: theme and size are new. Everything a v1 file holds — last gods,
  // last footprint, pins — is carried over as it is.
  1: (old) => ({
    theme: DEFAULT_SETTINGS.theme,
    size: DEFAULT_SETTINGS.size,
    ...old,
    schemaVersion: 2,
  }),
};

function isGodId(value: unknown): value is GodId {
  return typeof value === 'string' && Object.hasOwn(counterData.gods, value);
}

function isFootprintState(value: unknown): value is FootprintState {
  return value === 'collapsed' || value === 'default' || value === 'expanded';
}

function isThemeSetting(value: unknown): value is ThemeSetting {
  return value === 'light' || value === 'dark' || value === 'system';
}

function isSizeSetting(value: unknown): value is SizeSetting {
  return value === 'auto' || (SIZE_STEPS as readonly unknown[]).includes(value);
}

/** Keep only valid per-god pin lists; drops the `_comment` key and stale ids. */
function parsePins(value: unknown): Record<GodId, UnitId[]> {
  const pins: Record<GodId, UnitId[]> = {};
  if (typeof value !== 'object' || value === null) return pins;
  for (const [godId, list] of Object.entries(value as Record<string, unknown>)) {
    if (!isGodId(godId) || !Array.isArray(list)) continue;
    const unitIds = list.filter((id): id is string => typeof id === 'string');
    if (unitIds.length > 0) pins[godId] = unitIds;
  }
  return pins;
}

/** Parse the file text to a plain object, or null if it is not one. */
function parseObject(raw: string): RawSettings | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  return parsed as RawSettings;
}

/**
 * The schema version a settings object claims. A file with no usable version
 * is read as version 1, the oldest: every field is validated one by one
 * afterwards, so nothing in it is trusted on the strength of the label.
 */
function versionOf(obj: RawSettings): number {
  const version = obj.schemaVersion;
  return typeof version === 'number' && Number.isInteger(version) && version >= 1 ? version : 1;
}

/**
 * The schema version of a settings file's text, or null when the text is not
 * a settings object at all.
 */
export function storedSchemaVersion(raw: string): number | null {
  const obj = parseObject(raw);
  return obj === null ? null : versionOf(obj);
}

/**
 * Parse raw settings JSON into a validated `UserSettings` at the current
 * schema version.
 *
 * - A file from an OLDER build is migrated: what it holds is kept.
 * - A file from a NEWER build than this one understands starts fresh, rather
 *   than being misread.
 * - Invalid JSON falls back to defaults, and any single stale or malformed
 *   value falls back to its own default — the app never crashes on a bad
 *   settings file.
 */
export function parseSettings(raw: string): UserSettings {
  let obj = parseObject(raw);
  if (obj === null) return { ...DEFAULT_SETTINGS };

  let version = versionOf(obj);
  if (version > SETTINGS_SCHEMA_VERSION) return { ...DEFAULT_SETTINGS };
  while (version < SETTINGS_SCHEMA_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) return { ...DEFAULT_SETTINGS };
    obj = migrate(obj);
    version += 1;
  }

  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    theme: isThemeSetting(obj.theme) ? obj.theme : DEFAULT_SETTINGS.theme,
    size: isSizeSetting(obj.size) ? obj.size : DEFAULT_SETTINGS.size,
    lastPlayerGod: isGodId(obj.lastPlayerGod) ? obj.lastPlayerGod : null,
    lastOpponentGod: isGodId(obj.lastOpponentGod) ? obj.lastOpponentGod : null,
    lastFootprintState: isFootprintState(obj.lastFootprintState)
      ? obj.lastFootprintState
      : DEFAULT_SETTINGS.lastFootprintState,
    pinsByOpponentGod: parsePins(obj.pinsByOpponentGod),
  };
}

/** Settings as the pretty-printed, human-editable JSON written to disk. */
export function serializeSettings(settings: UserSettings): string {
  return `${JSON.stringify(settings, null, 2)}\n`;
}

/**
 * Load and validate the persisted settings (defaults if none/invalid). A file
 * left by an older build is rewritten in the current schema straight away, so
 * the upgrade is done once and does not wait for the user to change something.
 */
export async function loadSettings(): Promise<UserSettings> {
  const raw = await readSettingsFile();
  if (raw === null) return { ...DEFAULT_SETTINGS };
  const settings = parseSettings(raw);
  const stored = storedSchemaVersion(raw);
  if (stored !== null && stored < SETTINGS_SCHEMA_VERSION) await saveSettings(settings);
  return settings;
}

/** Persist settings as pretty-printed, human-editable JSON. */
export async function saveSettings(settings: UserSettings): Promise<void> {
  await writeSettingsFile(serializeSettings(settings));
}
