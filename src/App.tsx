/**
 * App shell — the window-mode state machine plus persistence.
 *
 * Holds the current footprint, the selected matchup, the user's pins, and the
 * look (theme and size); resolves the matchup from counter-data.json; and
 * keeps the OS window sized, scaled and placed to match. Each footprint
 * renders a view:
 *
 *   setup     → SetupView      pre-match god picker and its sub-screens
 *   collapsed → CollapsedView  the pip (FR-17)
 *   default   → StripView      compact strip overlay (FR-18)
 *   expanded  → StripView      full matchup strip (FR-19)
 *
 * Theme, size, last-used gods, last footprint, and per-opponent pins persist
 * to user-settings.json: restored once on launch, saved on every change
 * (requirements section 5.7). Window positions are remembered by the backend.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { resolveMatchup } from './data/resolve';
import type { FootprintState, GodId, SizeSetting, ThemeSetting, UnitId } from './data/schema';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './data/settings';
import {
  previewFrameStyle,
  previewSettings,
  previewUpdate,
  previewWindowInfo,
} from './lib/preview';
import { isTauri, onWindowInfo, quitApp, setWindowMode } from './lib/tauri';
import type { WindowInfo, WindowMode } from './lib/tauri';
import { followTheme } from './lib/theme';
import { checkForUpdate } from './lib/updateCheck';
import type { UpdateInfo } from './lib/updateCheck';
import { AboutView } from './views/AboutView';
import { CollapsedView } from './views/CollapsedView';
import { SetupView } from './views/SetupView';
import { StripView } from './views/StripView';

export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<WindowMode>('setup');
  const [player, setPlayer] = useState<GodId | null>(null);
  const [opponent, setOpponent] = useState<GodId | null>(null);
  const [pins, setPins] = useState<Record<GodId, UnitId[]>>({});
  const [lastFootprint, setLastFootprint] = useState<FootprintState>('default');
  const [firstLaunch, setFirstLaunch] = useState(true);
  const [theme, setTheme] = useState<ThemeSetting>(DEFAULT_SETTINGS.theme);
  const [size, setSize] = useState<SizeSetting>(DEFAULT_SETTINGS.size);
  // The size actually in effect, as the backend reports it (Auto resolved).
  const [windowInfo, setWindowInfo] = useState<WindowInfo>({ scalePercent: 100, autoPercent: 100 });
  // A newer release, if one exists. Checked once, in the background, at launch.
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  // True while the About screen is open straight from the strip's update chip.
  const [showingUpdate, setShowingUpdate] = useState(false);
  // Guards the persist effect from writing the freshly loaded settings
  // straight back, unchanged, on the run right after the initial load.
  const skipNextSave = useRef(true);

  // Restore persisted settings once, on launch.
  useEffect(() => {
    let cancelled = false;
    void loadSettings().then((stored) => {
      if (cancelled) return;
      const settings = previewSettings() ?? stored;
      setTheme(settings.theme);
      setSize(settings.size);
      setPins(settings.pinsByOpponentGod);
      setLastFootprint(settings.lastFootprintState);
      if (settings.lastPlayerGod && settings.lastOpponentGod) {
        setPlayer(settings.lastPlayerGod);
        setOpponent(settings.lastOpponentGod);
        setView(settings.lastFootprintState);
        setFirstLaunch(false);
      }
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Look for a newer release once per launch, whatever screen the app opens on.
  useEffect(() => {
    let cancelled = false;
    void (isTauri ? checkForUpdate() : Promise.resolve(previewUpdate())).then((info) => {
      if (!cancelled) setUpdateInfo(info);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Apply the theme, and keep following Windows while it is "Match Windows".
  useEffect(() => followTheme(theme), [theme]);

  // Remember the most recent in-match footprint, for restoration on relaunch.
  useEffect(() => {
    if (view !== 'setup') setLastFootprint(view);
  }, [view]);

  // Resolve the matchup once per selection/pin change; the views consume it.
  const matchup = useMemo(
    () =>
      player && opponent
        ? resolveMatchup(player, opponent, { pins: pins[opponent] })
        : null,
    [player, opponent, pins],
  );

  // Setup is shown for the setup footprint, and as a guard if no matchup yet.
  const footprint: WindowMode = view === 'setup' || !matchup ? 'setup' : view;

  // Keep the OS window in step with the footprint and the size setting. Waits
  // for the settings, so the first call — the one that shows the window — is
  // already for the right footprint at the right size.
  useEffect(() => {
    if (!loaded) return;
    if (!isTauri) {
      setWindowInfo(previewWindowInfo(size));
      return;
    }
    let cancelled = false;
    void setWindowMode(footprint, size).then((info) => {
      if (!cancelled && info) setWindowInfo(info);
    });
    return () => {
      cancelled = true;
    };
  }, [loaded, footprint, size]);

  // The backend re-sizes on its own when the window is dragged to a monitor
  // where Auto picks a different size; keep the displayed size in step.
  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | undefined;
    void onWindowInfo(setWindowInfo).then((unlisten) => {
      if (cancelled) unlisten();
      else stop = unlisten;
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  // Persist settings whenever they change (but not during the initial load,
  // nor on the first run right after it — that would just re-write what was
  // just read).
  useEffect(() => {
    if (!loaded) return;
    if (skipNextSave.current) {
      skipNextSave.current = false;
      return;
    }
    void saveSettings({
      schemaVersion: DEFAULT_SETTINGS.schemaVersion,
      theme,
      size,
      lastPlayerGod: player,
      lastOpponentGod: opponent,
      lastFootprintState: lastFootprint,
      pinsByOpponentGod: pins,
    });
  }, [loaded, theme, size, player, opponent, lastFootprint, pins]);

  // Save or clear an opponent god's threat pins (from the customizer).
  function handlePinsChange(opponentGodId: GodId, order: UnitId[] | null) {
    setPins((prev) => {
      if (order) return { ...prev, [opponentGodId]: order };
      const next = { ...prev };
      delete next[opponentGodId];
      return next;
    });
  }

  let screen: ReactNode = null;
  if (!loaded) {
    // Nothing to draw until the settings are in: the window is still hidden.
  } else if (footprint === 'setup' && showingUpdate && matchup) {
    // Reached from the strip's update chip: back returns to the strip.
    const backToStrip = () => {
      setShowingUpdate(false);
      setView(lastFootprint);
    };
    screen = <AboutView updateInfo={updateInfo} onClose={backToStrip} />;
  } else if (footprint === 'setup') {
    screen = (
      <SetupView
        firstLaunch={firstLaunch}
        initialPlayer={player}
        initialOpponent={opponent}
        pins={pins}
        onPinsChange={handlePinsChange}
        theme={theme}
        size={size}
        windowInfo={windowInfo}
        onThemeChange={setTheme}
        onSizeChange={setSize}
        updateInfo={updateInfo}
        onConfirm={(nextPlayer, nextOpponent) => {
          setPlayer(nextPlayer);
          setOpponent(nextOpponent);
          setFirstLaunch(false);
          setView('default');
        }}
        onClose={() => {
          // Cancel discards the draft: return to the current matchup, or quit
          // if there is none yet (first launch).
          if (matchup) setView(lastFootprint);
          else void quitApp();
        }}
      />
    );
  } else if (matchup && view === 'collapsed') {
    screen = <CollapsedView matchup={matchup} onExpand={() => setView('default')} />;
  } else if (matchup) {
    screen = (
      <StripView
        matchup={matchup}
        expanded={view === 'expanded'}
        updateInfo={updateInfo}
        onShowUpdate={() => {
          setShowingUpdate(true);
          setView('setup');
        }}
        onToggleExpand={() => setView(view === 'expanded' ? 'default' : 'expanded')}
        onMinimise={() => setView('collapsed')}
        onNewMatch={() => setView('setup')}
        onClose={() => void quitApp()}
      />
    );
  }

  // In Tauri the frame simply fills the OS window. In a plain browser it
  // stands in for that window: footprint-sized, scaled with CSS zoom.
  const frameStyle = isTauri ? undefined : previewFrameStyle(footprint, windowInfo.scalePercent);
  return (
    <div className="app-frame" style={frameStyle}>
      {screen}
    </div>
  );
}
