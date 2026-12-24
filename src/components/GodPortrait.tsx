/**
 * A circular god portrait slot (`.god-portrait`). Used by the setup picker —
 * in the vs-strip (36px) and the pantheon grid (44px) — and by the customizer
 * header (40px, ringed in the opponent colour).
 */

import { GodImage } from './imageSlots';

interface GodPortraitProps {
  god: { portrait: string } | null;
  size: number;
  /** Rings the portrait in the player or opponent colour when a god is set. */
  role?: 'player' | 'opponent';
}

export function GodPortrait({ god, size, role }: GodPortraitProps) {
  return (
    <div
      className={`god-portrait ${god && role ? role : ''}`}
      style={{ width: size, height: size }}
    >
      <GodImage god={god} silhouetteSize={Math.round(size * 0.55)} />
    </div>
  );
}
