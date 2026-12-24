/**
 * TypeScript model for counter-data.json (schema v4) and user-settings.json.
 *
 * The dataset is normalized: catalogs are keyed by id, everything else
 * references those ids. See docs/README.md for the authoritative description.
 *
 * Keys beginning with `_` in the JSON are documentation and are ignored at
 * runtime. They are not modelled here; resolution code only ever accesses
 * sections by a known id, so `_comment` siblings are never touched.
 */

export type PantheonId = string;
export type GodId = string;
export type UnitId = string;
export type MinorGodId = string;

export type CategoryId =
  | 'infantry'
  | 'ranged'
  | 'cavalry'
  | 'siege'
  | 'myth'
  | 'hero'
  | 'building';

/** Roles used as keys in a pantheon roster and referenced by counterPlan. */
export type RosterRole =
  | 'infantry'
  | 'ranged'
  | 'cavalry'
  | 'siege'
  | 'hero'
  | 'counterInfantry'
  | 'counterRanged'
  | 'counterCavalry';

/**
 * What a unit is built to do. The engine reads it on an ENEMY unit to learn
 * that unit's specialty: a role listed in `counterSpecialties` (the three
 * `counter*` roles) means "built to kill that category"; any other role means
 * the unit has no specialty.
 */
export type CounterRole =
  | 'general'
  | 'counterInfantry'
  | 'counterRanged'
  | 'counterCavalry'
  | 'antiBuilding'
  | 'antiMyth';

export type Age = 'classical' | 'heroic' | 'mythic';
export type Confidence = 'high' | 'low';

export interface Category {
  label: string;
  description: string;
}

export interface CounterPlanEntry {
  /**
   * Roster roles to build against this enemy category (or, on a unit, against
   * that one unit), in preference order.
   */
  roles: RosterRole[];
  /** Plain-language tip shown in the app. */
  note: string;
}

/** What a specialised counterRole means for the unit that carries it. */
export interface CounterSpecialty {
  /** The category the unit is built to kill. */
  strongAgainst: CategoryId;
  /** Plain-language caveat appended to the counter tip for such a threat. */
  note: string;
}

export interface Pantheon {
  label: string;
  /** A pantheon may lack some roles (e.g. Norse has no `ranged`). */
  roster: Partial<Record<RosterRole, UnitId>>;
}

export interface God {
  name: string;
  pantheon: PantheonId;
  portrait: string;
}

export interface Unit {
  name: string;
  category: CategoryId;
  /** What the unit is built to do; gives an enemy unit its specialty. */
  counterRole: CounterRole;
  pantheon: PantheonId;
  image: string;
  isMyth: boolean;
  /** Fortress/unique units are restricted to one major god. */
  uniqueTo?: GodId;
  /**
   * Per-unit exception: when this unit is the THREAT, this plan replaces
   * counterPlan[category]. The specialty filter still applies to it.
   */
  counterPlan?: CounterPlanEntry;
}

export interface MinorGod {
  name: string;
  pantheon: PantheonId;
  age: Age;
  mythUnits: UnitId[];
  confidence: Confidence;
}

/**
 * A myth unit that does not come from a minor god: it is trained at a
 * building by one major god (`godMythUnits`) or by every god of a pantheon
 * (`pantheonMythUnits`).
 */
export interface BuildingMythUnit {
  unit: UnitId;
  /** The building that trains it, shown in the UI as "via <building>". */
  building: string;
  confidence: Confidence;
}

export interface GodMinorChoices {
  classical: MinorGodId[];
  heroic: MinorGodId[];
  mythic: MinorGodId[];
}

export interface ThreatEntry {
  unit: UnitId;
  priority: number;
}

/**
 * A player-god-specific exception to counterPlan. The dataset ships this
 * section empty; modelled here as an ordered list of counter unit ids that
 * replaces the computed recommendation.
 */
export type CounterOverride = UnitId[];

/**
 * Only the sections the resolution engine reads are modelled here.
 * `counter-data.json` also carries `counterRoles` and `categoryCounters` —
 * curator reference that no runtime code consumes, so they are deliberately
 * left untyped.
 */
export interface CounterData {
  schemaVersion: number;
  gamePatch: string;
  lastUpdated: string;
  categories: Record<CategoryId, Category>;
  counterPlan: Record<CategoryId, CounterPlanEntry>;
  /** Only the specialised counterRoles have an entry; the rest have none. */
  counterSpecialties: Partial<Record<CounterRole, CounterSpecialty>>;
  pantheons: Record<PantheonId, Pantheon>;
  gods: Record<GodId, God>;
  units: Record<UnitId, Unit>;
  minorGods: Record<MinorGodId, MinorGod>;
  godMinorChoices: Record<GodId, GodMinorChoices>;
  /** Myth units one major god trains at a building, whatever its minor gods. */
  godMythUnits: Record<GodId, BuildingMythUnit[]>;
  /** Myth units every god of a pantheon trains at a building. */
  pantheonMythUnits: Record<PantheonId, BuildingMythUnit[]>;
  pantheonThreats: Record<PantheonId, ThreatEntry[]>;
  godSpecificThreats: Record<GodId, ThreatEntry[]>;
  counterOverrides: Record<GodId, Record<UnitId, CounterOverride>>;
}

/** A catalog entry paired with its id, for convenient runtime use. */
export type WithId<T> = T & { id: string };
export type GodWithId = WithId<God>;
export type UnitWithId = WithId<Unit>;

/* ---- user-settings.json (schema v2) ------------------------------------- */

export type FootprintState = 'collapsed' | 'default' | 'expanded';

/** Colour theme. `system` is shown as "Match Windows" and follows it live. */
export type ThemeSetting = 'light' | 'dark' | 'system';

/**
 * UI size: `auto` fits the monitor the window is on, otherwise a fixed
 * percentage. The size scales text, pictures and the window together.
 */
export type SizeSetting = 'auto' | 100 | 125 | 150 | 175 | 200;

export interface UserSettings {
  schemaVersion: number;
  /** Added in schema v2. */
  theme: ThemeSetting;
  /** Added in schema v2. */
  size: SizeSetting;
  lastPlayerGod: GodId | null;
  lastOpponentGod: GodId | null;
  lastFootprintState: FootprintState;
  /** Per-opponent-god ordered unit-id lists overriding default threat order. */
  pinsByOpponentGod: Record<GodId, UnitId[]>;
}
