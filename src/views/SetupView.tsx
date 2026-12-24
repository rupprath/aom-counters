/**
 * Setup screen — the pre-match god picker (400x660 at 100%).
 *
 * Flow: click a vs-slot to make it active, click a god to fill it. Picking
 * the player auto-advances to the opponent slot. The same god may fill both
 * slots — mirror matches happen — so nothing is ever disabled; the cell held
 * by the other slot just carries a small tag saying whose it is. Once both
 * are set the footer confirms.
 *
 * Selection is held as a local draft, seeded from the current matchup. Only
 * "Start matchup" commits it; Cancel / close discard the draft and leave the
 * current matchup untouched.
 *
 * The setup screen is also the hub for the setup-time sub-screens: Settings
 * (theme and size), the per-opponent threat customizer (FR-21), and About.
 * They render in place of the picker, so the picker's draft survives the
 * round trip.
 */

import { useState } from 'react';
import { GodPortrait } from '../components/GodPortrait';
import { pantheonList } from '../data/catalog';
import { counterData } from '../data/counterData';
import type { GodId, SizeSetting, ThemeSetting, UnitId } from '../data/schema';
import { softHyphenate } from '../lib/hyphenate';
import type { WindowInfo } from '../lib/tauri';
import type { UpdateInfo } from '../lib/updateCheck';
import { Icon } from '../shell/icons';
import { WinTitlebar } from '../shell/WinTitlebar';
import { AboutView } from './AboutView';
import { CustomizeView } from './CustomizeView';
import { SettingsView } from './SettingsView';

type Slot = 'player' | 'opponent';
type SubScreen = 'settings' | 'customize' | 'about' | null;

/**
 * Room for a god's name, in em of its own font size (see `.god-name` and
 * `.vs-name` in app.css): a grid cell is 76px inside at 12.5px once the
 * list's scrollbar is showing, a vs-slot leaves 100px at 14.5px. Only the
 * longest names need a break.
 */
const CELL_NAME_FIT = 76 / 12.5;
const SLOT_NAME_FIT = 100 / 14.5;

interface SetupViewProps {
  firstLaunch: boolean;
  /** The current matchup's gods, used to seed the picker draft. */
  initialPlayer: GodId | null;
  initialOpponent: GodId | null;
  /** Per-opponent pins, for the customizer sub-screen. */
  pins: Record<GodId, UnitId[]>;
  onConfirm: (player: GodId, opponent: GodId) => void;
  onClose: () => void;
  /** Save (order) or clear (null) the pins for an opponent god. */
  onPinsChange: (opponentGodId: GodId, order: UnitId[] | null) => void;
  /** The look, for the Settings sub-screen. Changes apply immediately. */
  theme: ThemeSetting;
  size: SizeSetting;
  windowInfo: WindowInfo;
  onThemeChange: (theme: ThemeSetting) => void;
  onSizeChange: (size: SizeSetting) => void;
  /** A newer release, or null — surfaced as a badge and an About card. */
  updateInfo: UpdateInfo | null;
}

const PANTHEONS = pantheonList();

export function SetupView({
  firstLaunch,
  initialPlayer,
  initialOpponent,
  pins,
  onConfirm,
  onClose,
  onPinsChange,
  theme,
  size,
  windowInfo,
  onThemeChange,
  onSizeChange,
  updateInfo,
}: SetupViewProps) {
  const [player, setPlayer] = useState<GodId | null>(initialPlayer);
  const [opponent, setOpponent] = useState<GodId | null>(initialOpponent);
  // The active slot starts on the player, unless one is already chosen.
  const [slot, setSlot] = useState<Slot>(initialPlayer ? 'opponent' : 'player');
  const [sub, setSub] = useState<SubScreen>(null);

  // Sub-screens render in place of the picker; the draft above is preserved.
  if (sub === 'settings') {
    return (
      <SettingsView
        theme={theme}
        size={size}
        windowInfo={windowInfo}
        onThemeChange={onThemeChange}
        onSizeChange={onSizeChange}
        onClose={() => setSub(null)}
      />
    );
  }
  if (sub === 'customize' && opponent) {
    return (
      <CustomizeView
        opponentGodId={opponent}
        currentPins={pins[opponent]}
        onSave={(order) => {
          onPinsChange(opponent, order);
          setSub(null);
        }}
        onClose={() => setSub(null)}
      />
    );
  }
  if (sub === 'about') {
    return <AboutView onClose={() => setSub(null)} updateInfo={updateInfo} />;
  }

  const ready = player !== null && opponent !== null;
  // The welcome banner shows on first launch, or whenever both slots are empty.
  const showIntro = firstLaunch || (player === null && opponent === null);
  // Customization is a power-user feature: never surfaced on first launch.
  const showCustomize = opponent !== null && !firstLaunch;

  const godName = (id: GodId | null): string | null =>
    id ? (counterData.gods[id]?.name ?? null) : null;

  // The god in the slot being filled, and the one in the other slot.
  const mine = slot === 'player' ? player : opponent;
  const theirs = slot === 'player' ? opponent : player;
  // Whose god the other slot's is, from the user's side of the table.
  const other: Slot = slot === 'player' ? 'opponent' : 'player';
  const otherTag = other === 'player' ? 'You' : 'Them';
  const otherHint = other === 'player' ? 'your god' : "your opponent's god";

  function pick(godId: GodId) {
    if (slot === 'player') {
      setPlayer(godId);
      if (opponent === null) setSlot('opponent');
    } else {
      setOpponent(godId);
    }
  }

  function slotButton(which: Slot, label: string, godId: GodId | null) {
    const name = godName(godId);
    return (
      <button
        type="button"
        className={`vs-slot ${which} ${slot === which ? 'ring' : ''} ${godId ? '' : 'empty'}`}
        onClick={() => setSlot(which)}
        aria-pressed={slot === which}
        title={slot === which ? undefined : `Change ${label.toLowerCase()}`}
      >
        <GodPortrait god={godId ? (counterData.gods[godId] ?? null) : null} size={36} />
        <span className="vs-text">
          <span className="vs-label">{label}</span>
          <span className="vs-name">
            {name ? softHyphenate(name, SLOT_NAME_FIT) : 'Tap to pick'}
          </span>
        </span>
      </button>
    );
  }

  return (
    <div className="win">
      <WinTitlebar
        title={`AoM Counters · ${firstLaunch ? 'Welcome' : 'Setup'}`}
        onClose={onClose}
        onSettings={() => setSub('settings')}
      />

      {showIntro && (
        <div className="setup-intro">
          <div className="setup-intro-eyebrow">
            {firstLaunch ? 'Welcome — first match' : 'New match'}
          </div>
          <div className="setup-intro-msg">
            Pick the god <b>you're playing</b> first, then your opponent's.
          </div>
          <div className="setup-intro-steps">
            <span className={`step ${slot === 'player' ? 'active' : player ? 'done' : ''}`}>
              <span className="n">1</span> Your god
            </span>
            <span className="step-sep" />
            <span className={`step ${slot === 'opponent' ? 'active' : opponent ? 'done' : ''}`}>
              <span className="n">2</span> Opponent
            </span>
          </div>
        </div>
      )}

      <div className="vs-strip">
        {slotButton('player', 'You play', player)}
        <span className="vs-sep">vs</span>
        {slotButton('opponent', 'Opponent', opponent)}
      </div>

      <div className="scroll picker">
        {PANTHEONS.map((pantheon) => (
          <div key={pantheon.id}>
            <div className="pantheon-hd">
              <span>{pantheon.label}</span>
              <span className="rule" />
              <span>{pantheon.gods.length}</span>
            </div>
            <div className="god-grid">
              {pantheon.gods.map((god) => {
                const selected = mine === god.id;
                const heldByOther = theirs === god.id;
                return (
                  <button
                    key={god.id}
                    type="button"
                    className={`god-cell ${selected ? 'selected' : ''}`}
                    onClick={() => pick(god.id)}
                    aria-pressed={selected}
                    title={heldByOther ? `${god.name} — ${otherHint}` : god.name}
                  >
                    <GodPortrait god={god} size={44} />
                    <span className="god-name">{softHyphenate(god.name, CELL_NAME_FIT)}</span>
                    {selected && (
                      <span className="god-check">
                        <Icon name="check" size={12} />
                      </span>
                    )}
                    {heldByOther && <span className={`god-tag ${other}`}>{otherTag}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {showCustomize && opponent && (
        <div className="customize-bar">
          <button
            type="button"
            className="btn ghost"
            onClick={() => setSub('customize')}
            title={`Reorder which of ${godName(opponent)}'s units come first in the strip`}
          >
            Customize {godName(opponent)}'s threat order
          </button>
        </div>
      )}

      <div className="sub-footer">
        <button
          type="button"
          className="btn ghost"
          onClick={() => setSub('about')}
          title={updateInfo ? `Update available — v${updateInfo.latest}` : undefined}
        >
          About
          {updateInfo && <span className="update-badge" aria-hidden="true" />}
        </button>
        <button type="button" className="btn ghost" onClick={onClose}>
          Cancel
        </button>
        <div className="spacer" />
        <button
          type="button"
          className="btn primary"
          disabled={!ready}
          onClick={() => {
            if (player && opponent) onConfirm(player, opponent);
          }}
        >
          {ready ? 'Start matchup →' : 'Pick both gods'}
        </button>
      </div>
    </div>
  );
}
