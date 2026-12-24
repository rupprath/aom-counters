/**
 * One unit as a strip column: its picture on a tile with a category edge
 * stripe, its name, and its category (FR-10: category + name + image).
 *
 * Shared by the strip, where it is a threat or a counter, and the Settings
 * screen, where three of them preview the chosen size.
 */

import { UnitImage } from './imageSlots';
import type { UnitWithId } from '../data/schema';
import { UNIT_NAME_BOX, fitName } from '../lib/hyphenate';

interface UnitCellProps {
  unit: UnitWithId;
  className?: string;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

export function UnitCell({ unit, className, onMouseEnter, onMouseLeave }: UnitCellProps) {
  const isMyth = unit.category === 'myth';
  // A word wider than the column gets soft hyphens, so it breaks at a
  // syllable with a hyphen; a name that would run to three lines is set a
  // little smaller so it takes two.
  const name = fitName(unit.name, UNIT_NAME_BOX);
  return (
    <div
      className={`col ${className ?? ''}`}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      title={unit.name}
    >
      <div className={`tile cat-${unit.category} ${isMyth ? 'myth' : ''}`}>
        <span className="edge" />
        <UnitImage unit={unit} silhouetteSize={22} />
      </div>
      <div className={`name ${name.tight ? 'tight' : ''}`}>{name.text}</div>
      <div className={`cat cat-${unit.category}`}>{unit.category}</div>
    </div>
  );
}
