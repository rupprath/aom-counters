/**
 * Collapsed footprint (FR-17) — the smallest state: a single small pip the
 * user can tuck into a corner. Clicking a face expands back to the default
 * strip; the rim around the faces is the window's drag handle.
 */

import { GodImage } from '../components/imageSlots';
import type { ResolvedMatchup } from '../data/resolve';

interface CollapsedViewProps {
  matchup: ResolvedMatchup;
  onExpand: () => void;
}

export function CollapsedView({ matchup, onExpand }: CollapsedViewProps) {
  const { player, opponent } = matchup;
  const label = `${player.name} against ${opponent.name}. Click to open the strip.`;
  return (
    <div className="app-collapsed">
      <div
        className="pip"
        data-tauri-drag-region
        onClick={onExpand}
        title={label}
        aria-label={label}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onExpand();
          }
        }}
      >
        <div className="pip-portrait p1">
          <GodImage god={player} silhouetteSize={14} />
        </div>
        <div className="pip-portrait p2">
          <GodImage god={opponent} silhouetteSize={14} />
        </div>
        <div className="pip-vs">vs</div>
      </div>
    </div>
  );
}
