/**
 * Strip — the in-game always-on-top counter display. Two stacked regions:
 * enemy threats on top, the units to build against them below. Each column is
 * a matchup pair — read down a column to see what to queue against the unit
 * above it.
 *
 * Footprints (FR-18/19): `default` summarises the enemy myth units as one
 * tile; `expanded` lists every possible myth unit by name. Both resolve to
 * the single hero counter (FR-13). The two tracks scroll in lockstep so the
 * paired columns stay aligned.
 */

import { useRef, useState } from 'react';
import type { CSSProperties, ReactNode, RefObject, WheelEvent } from 'react';
import { GodImage, UnitImage } from '../components/imageSlots';
import { UnitCell } from '../components/UnitCell';
import { counterData } from '../data/counterData';
import type { ResolvedMatchup } from '../data/resolve';
import type { UnitWithId } from '../data/schema';
import { MYTH_NAME_BOX, MYTH_VIA_FIT_EM, fitName, softHyphenate } from '../lib/hyphenate';
import type { UpdateInfo } from '../lib/updateCheck';
import { Icon } from '../shell/icons';
import { Silhouette } from '../shell/Silhouette';
import { WinButton } from '../shell/WinButton';
import { Grip } from '../shell/WinTitlebar';

/** The patch number alone, e.g. "19.10195" from "19.10195 Obsidian Mirror". */
const PATCH = counterData.gamePatch.split(' ')[0] ?? counterData.gamePatch;

/**
 * Room for the hero's name, in em of its own font size: the hero zone at its
 * narrowest (150px) less its padding, tile and gap, over the 13.5px name (see
 * `.hero-zone` in app.css). Words wider than this get soft hyphens.
 */
const HERO_NAME_FIT = 76 / 13.5;

/** Identifies a threat-counter column pair for hover linking ('myth' = group). */
type PairKey = string;

interface HoverProps {
  hovered: PairKey | null;
  setHovered: (key: PairKey | null) => void;
}

/** One matchup column — an enemy threat or its recommended counter. */
function UnitCol({
  unit,
  pairKey,
  hovered,
  setHovered,
}: HoverProps & { unit: UnitWithId; pairKey: PairKey }) {
  return (
    <UnitCell
      unit={unit}
      className={hovered === pairKey ? 'pair-hover' : undefined}
      onMouseEnter={() => setHovered(pairKey)}
      onMouseLeave={() => setHovered(null)}
    />
  );
}

/** One possible enemy myth unit, with the minor god (or building) it comes from. */
function MythCol({
  unit,
  via,
  hovered,
  setHovered,
}: HoverProps & { unit: UnitWithId; via: string }) {
  const name = fitName(unit.name, MYTH_NAME_BOX);
  return (
    <div
      className={`col myth-col ${hovered === 'myth' ? 'pair-hover' : ''}`}
      onMouseEnter={() => setHovered('myth')}
      onMouseLeave={() => setHovered(null)}
      title={`${unit.name} — via ${via}`}
    >
      <div className="tile cat-myth myth">
        <span className="edge" />
        <UnitImage unit={unit} silhouetteSize={18} />
      </div>
      <div className={`name ${name.tight ? 'tight' : ''}`}>{name.text}</div>
      <div className="via">via {softHyphenate(via, MYTH_VIA_FIT_EM)}</div>
    </div>
  );
}

/**
 * The picture on top of the myth summary's stack: the first of the myth units
 * that has one. Some units have no screenshot yet, and a blank top card would
 * make the whole group look unfinished.
 */
function FirstPicture({ units }: { units: UnitWithId[] }) {
  const [index, setIndex] = useState(0);
  const unit = units[index];
  if (!unit) return <Silhouette size={18} kind="unit" />;
  return (
    <img
      className="slot-img"
      src={`/${unit.image}`}
      alt=""
      draggable={false}
      onError={() => setIndex(index + 1)}
    />
  );
}

/** Default footprint: the whole myth group shown as one summary tile (FR-14). */
function MythSummaryCol({
  units,
  onExpand,
  hovered,
  setHovered,
}: HoverProps & { units: UnitWithId[]; onExpand: () => void }) {
  const count = units.length;
  const label = `Show the ${count} possible myth units`;
  return (
    <button
      type="button"
      className={`col myth-summary ${hovered === 'myth' ? 'pair-hover' : ''}`}
      onMouseEnter={() => setHovered('myth')}
      onMouseLeave={() => setHovered(null)}
      onClick={onExpand}
      title={label}
      aria-label={label}
    >
      <span className="stack">
        <span className="t t3" />
        <span className="t t2" />
        <span className="t t1">
          <FirstPicture units={units} />
        </span>
        <span className="badge">×{count}</span>
      </span>
      <span className="name">Myth units</span>
      <span className="via">
        {count} possible
        <span className="chev">
          <Icon name="down" size={10} />
        </span>
      </span>
    </button>
  );
}

/** The single hero cell that answers the entire enemy myth group (FR-13). */
function HeroZone({
  hero,
  mythCount,
  expanded,
  hovered,
  setHovered,
}: HoverProps & { hero: UnitWithId; mythCount: number; expanded: boolean }) {
  return (
    <div
      className={`hero-zone ${hovered === 'myth' ? 'hov' : ''}`}
      onMouseEnter={() => setHovered('myth')}
      onMouseLeave={() => setHovered(null)}
    >
      <div className="tile cat-hero">
        <span className="edge" />
        <UnitImage unit={hero} silhouetteSize={20} />
      </div>
      <div className="body">
        <div className="name">{softHyphenate(hero.name, HERO_NAME_FIT)}</div>
        <div className="sub">
          {expanded ? `Beats all ${mythCount} myth units` : 'Beats every myth unit'}
        </div>
      </div>
    </div>
  );
}

interface StripViewProps {
  matchup: ResolvedMatchup;
  expanded: boolean;
  /** A newer release, shown as a small chip in the bar; null when current. */
  updateInfo: UpdateInfo | null;
  /** Open the About screen at its update card. */
  onShowUpdate: () => void;
  onToggleExpand: () => void;
  onMinimise: () => void;
  onNewMatch: () => void;
  onClose: () => void;
}

export function StripView({
  matchup,
  expanded,
  updateInfo,
  onShowUpdate,
  onToggleExpand,
  onMinimise,
  onNewMatch,
  onClose,
}: StripViewProps) {
  const [hovered, setHovered] = useState<PairKey | null>(null);
  const enemyTrack = useRef<HTMLDivElement>(null);
  const counterTrack = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);

  // Keep the two horizontal tracks aligned so each column reads top-to-bottom.
  function syncScroll(from: RefObject<HTMLDivElement>, to: RefObject<HTMLDivElement>) {
    if (syncing.current) return;
    const source = from.current;
    const target = to.current;
    if (!source || !target) return;
    syncing.current = true;
    target.scrollLeft = source.scrollLeft;
    requestAnimationFrame(() => {
      syncing.current = false;
    });
  }

  // An ordinary mouse wheel scrolls the tracks sideways — there is nothing to
  // scroll vertically, and no other way to reach columns that do not fit.
  function wheelSideways(event: WheelEvent<HTMLDivElement>) {
    if (event.deltaX !== 0 || event.deltaY === 0) return;
    event.currentTarget.scrollLeft += event.deltaY;
  }

  const { player, opponent, threats, mythUnits, mythCounter } = matchup;
  const hero = mythCounter.units[0];
  const firstMyth = mythUnits[0];
  const hover: HoverProps = { hovered, setHovered };
  // Read by the stylesheet to give both tracks the same scrolling width.
  const metrics = { '--myth-count': mythUnits.length } as CSSProperties;

  return (
    <div className={`strip ${expanded ? 'expanded' : ''}`} style={metrics}>
      <div className="strip-bar" data-tauri-drag-region>
        <Grip />
        <span className="vs-mini" data-tauri-drag-region>
          <span className="gp p1">
            <GodImage god={player} silhouetteSize={12} />
          </span>
          <span className="glyph">{player.name}</span>
          <span className="arrow">→</span>
          <span className="glyph">{opponent.name}</span>
          <span className="gp p2">
            <GodImage god={opponent} silhouetteSize={12} />
          </span>
        </span>
        <span className="meta" data-tauri-drag-region>
          Game patch {PATCH}
        </span>
        <span className="strip-actions">
          {updateInfo && (
            <button
              type="button"
              className="update-chip"
              onClick={onShowUpdate}
              title={`Version ${updateInfo.latest} is available — open About to update`}
            >
              <span className="dot" aria-hidden="true" />
              Update
            </button>
          )}
          <button
            type="button"
            className="new-match-btn"
            onClick={onNewMatch}
            title="Pick a new matchup"
          >
            <Icon name="swap" size={12} />
            <span>New match</span>
          </button>
          <WinButton
            title={expanded ? 'Collapse to compact view' : 'Expand to full matchup'}
            onClick={onToggleExpand}
          >
            <Icon name={expanded ? 'collapse' : 'expand'} size={12} />
          </WinButton>
          <WinButton title="Collapse to icon" onClick={onMinimise}>
            <Icon name="minus" size={12} />
          </WinButton>
          <WinButton title="Close" kind="close" onClick={onClose}>
            <Icon name="close" size={12} />
          </WinButton>
        </span>
      </div>

      <div className="strip-body">
        {/* Enemy threats */}
        <div className="strip-row enemy">
          <div className="row-label enemy">
            <div className="kicker">They build</div>
            <div className="head">Enemy uses</div>
          </div>
          <div
            className="row-track"
            ref={enemyTrack}
            onScroll={() => syncScroll(enemyTrack, counterTrack)}
            onWheel={wheelSideways}
          >
            {threats.map((threat) => (
              <UnitCol
                key={threat.unit.id}
                unit={threat.unit}
                pairKey={threat.unit.id}
                {...hover}
              />
            ))}
            {firstMyth && (
              <>
                <div className="myth-divider" />
                {expanded ? (
                  <>
                    {mythUnits.map((myth) => (
                      <MythCol
                        key={myth.unit.id}
                        unit={myth.unit}
                        via={myth.via[0]?.name ?? '—'}
                        {...hover}
                      />
                    ))}
                    <button
                      type="button"
                      className="myth-fold"
                      onClick={onToggleExpand}
                      title="Collapse the myth list"
                      aria-label="Collapse the myth list"
                    >
                      <Icon name="up" size={10} />
                    </button>
                  </>
                ) : (
                  <MythSummaryCol
                    // Keyed by matchup, so the picture search starts afresh.
                    key={opponent.id}
                    units={mythUnits.map((myth) => myth.unit)}
                    onExpand={onToggleExpand}
                    {...hover}
                  />
                )}
              </>
            )}
            <div className="row-end" />
          </div>
        </div>

        {/* Recommended counters */}
        <div className="strip-row counter">
          <div className="row-label counter">
            <div className="kicker">You build</div>
            <div className="head">Counter with</div>
          </div>
          <div
            className="row-track"
            ref={counterTrack}
            onScroll={() => syncScroll(counterTrack, enemyTrack)}
            onWheel={wheelSideways}
          >
            {threats.map((threat): ReactNode => {
              const counterUnit = threat.counter.units[0];
              if (!counterUnit) return <div className="col" key={threat.unit.id} />;
              return (
                <UnitCol
                  key={threat.unit.id}
                  unit={counterUnit}
                  pairKey={threat.unit.id}
                  {...hover}
                />
              );
            })}
            {firstMyth && hero ? (
              <>
                <div className="myth-divider" />
                <HeroZone
                  hero={hero}
                  mythCount={mythUnits.length}
                  expanded={expanded}
                  {...hover}
                />
              </>
            ) : (
              <div className="row-end" />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
