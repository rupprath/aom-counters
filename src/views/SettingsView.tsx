/**
 * Settings screen — the look of the app: colour theme and size.
 *
 * A setup-time sub-screen, opened from the gear in the Setup title bar and
 * drawn in place of the picker. Every change applies at once (the window
 * re-themes or re-sizes under the pointer) and is saved; there is nothing to
 * confirm, so the footer only has Done.
 */

import type { ReactNode } from 'react';
import { UnitCell } from '../components/UnitCell';
import { counterData } from '../data/counterData';
import type { CategoryId, SizeSetting, ThemeSetting, UnitWithId } from '../data/schema';
import { SIZE_STEPS } from '../lib/size';
import type { WindowInfo } from '../lib/tauri';
import { Icon } from '../shell/icons';
import { WinTitlebar } from '../shell/WinTitlebar';

interface SettingsViewProps {
  theme: ThemeSetting;
  size: SizeSetting;
  /** The size in effect, and what Auto picks on this monitor. */
  windowInfo: WindowInfo;
  onThemeChange: (theme: ThemeSetting) => void;
  onSizeChange: (size: SizeSetting) => void;
  onClose: () => void;
}

const THEMES: { id: ThemeSetting; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'Match Windows' },
];

/**
 * The three units drawn as the size preview: one each of infantry, ranged and
 * cavalry, so three category colours show. Named units are preferred; if the
 * dataset ever drops one, the first unit of that category stands in.
 */
const PREVIEW_PICKS: { id: string; category: CategoryId }[] = [
  { id: 'gr_hoplite', category: 'infantry' },
  { id: 'gr_toxotes', category: 'ranged' },
  { id: 'gr_hippeus', category: 'cavalry' },
];

function previewUnits(): UnitWithId[] {
  const units = counterData.units;
  const picked: UnitWithId[] = [];
  for (const pick of PREVIEW_PICKS) {
    const named = units[pick.id];
    if (named) {
      picked.push({ ...named, id: pick.id });
      continue;
    }
    const fallback = Object.entries(units).find(
      ([, unit]) => unit.category === pick.category && !unit.isMyth,
    );
    if (fallback) picked.push({ ...fallback[1], id: fallback[0] });
  }
  return picked;
}

const PREVIEW_UNITS = previewUnits();

/** A miniature of the app in one theme: a bar and two tiles. */
function SwatchHalf({ look }: { look: 'light' | 'dark' }) {
  return (
    <span className={`swatch-half ${look}`}>
      <span className="swatch-bar" />
      <span className="swatch-tiles">
        <i />
        <i />
      </span>
    </span>
  );
}

function Swatch({ theme }: { theme: ThemeSetting }) {
  let halves: ReactNode;
  if (theme === 'system') {
    halves = (
      <>
        <SwatchHalf look="light" />
        <SwatchHalf look="dark" />
      </>
    );
  } else {
    halves = <SwatchHalf look={theme} />;
  }
  return <span className={`swatch ${theme}`}>{halves}</span>;
}

export function SettingsView({
  theme,
  size,
  windowInfo,
  onThemeChange,
  onSizeChange,
  onClose,
}: SettingsViewProps) {
  const auto = size === 'auto';
  return (
    <div className="win">
      <WinTitlebar title="AoM Counters · Settings" onClose={onClose} />

      <div className="scroll settings">
        <section className="settings-section">
          <h3 className="settings-head">Theme</h3>
          <div className="theme-cards">
            {THEMES.map((option) => {
              const on = theme === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  className={`theme-card ${on ? 'on' : ''}`}
                  aria-pressed={on}
                  onClick={() => onThemeChange(option.id)}
                >
                  <Swatch theme={option.id} />
                  <span className="theme-label">{option.label}</span>
                  {on && (
                    <span className="theme-check">
                      <Icon name="check" size={11} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        <section className="settings-section">
          <h3 className="settings-head">Size</h3>
          <p className="settings-text">
            Scales everything together: text, pictures and the window.
          </p>
          <button
            type="button"
            className={`size-auto ${auto ? 'on' : ''}`}
            aria-pressed={auto}
            onClick={() => onSizeChange('auto')}
          >
            <span className="radio" aria-hidden="true" />
            <span className="size-auto-text">
              <span className="size-auto-title">Auto</span>
              <span className="size-auto-sub">
                Fits the monitor the window is on.{' '}
                {auto
                  ? `Right now: ${windowInfo.scalePercent}%`
                  : `Would pick ${windowInfo.autoPercent}% here`}
              </span>
            </span>
          </button>
          <div className="size-steps">
            {SIZE_STEPS.map((step) => {
              const on = size === step;
              return (
                <button
                  key={step}
                  type="button"
                  className={`size-step ${on ? 'on' : ''}`}
                  aria-pressed={on}
                  onClick={() => onSizeChange(step)}
                >
                  {step}%
                </button>
              );
            })}
          </div>
          <p className="settings-text">
            The window never grows past the edge of your screen. If a size
            can't fit, the strip scrolls sideways.
          </p>
        </section>

        <section className="settings-section">
          <h3 className="settings-head">Preview at {windowInfo.scalePercent}%</h3>
          <div className="size-preview">
            {PREVIEW_UNITS.map((unit) => (
              <UnitCell key={unit.id} unit={unit} />
            ))}
          </div>
        </section>
      </div>

      <div className="sub-footer">
        <div className="spacer" />
        <button type="button" className="btn primary" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}
