/**
 * Runtime resolution engine.
 *
 * Pure, framework-free functions that turn a (player god, opponent god) pair
 * into the data the UI renders. This is the core value of the app and is kept
 * deliberately free of React / Tauri so it can be unit-tested in isolation and
 * reused unchanged in a future web port.
 *
 * The algorithm follows docs/README.md "Runtime resolution":
 *
 *  1. Enemy threats  = pantheonThreats[opponent.pantheon] + godSpecificThreats[opponent],
 *                      ordered by priority.
 *  2. Enemy myth     = minorGods[m].mythUnits for every m in
 *                      godMinorChoices[opponent] across all three Ages, then
 *                      godMythUnits[opponent], then
 *                      pantheonMythUnits[opponent.pantheon]; de-duplicated,
 *                      each shown as "possible".
 *  3. Counter        = for a threat of category C, the roles of the threat's
 *                      own counterPlan (if it carries one) or else of
 *                      counterPlan[C], resolved through
 *                      pantheons[player.pantheon].roster.
 *                      The enemy myth group always resolves to the player's hero.
 *  4. Override       = counterOverrides[player][threatUnit] replaces step 3.
 *
 * Two things make step 3 skip a role and move on to the next one in the list:
 *
 *  - Role fallback: the player's pantheon has no unit for that role (e.g. the
 *    Norse roster has no `ranged`).
 *  - Specialty filter: the role's unit belongs to the category the threat is
 *    built to kill. A Hypaspist kills infantry, so no infantry unit is ever
 *    recommended against it while the roster has an alternative. If every
 *    role is filtered out, the roles are resolved again without the filter so
 *    there is always an answer.
 */

import type {
  Age,
  BuildingMythUnit,
  CategoryId,
  Confidence,
  CounterData,
  CounterSpecialty,
  GodId,
  GodWithId,
  MinorGodId,
  Pantheon,
  RosterRole,
  ThreatEntry,
  Unit,
  UnitId,
  UnitWithId,
} from './schema';
import { counterData } from './counterData';

/* ---- resolved shapes ---------------------------------------------------- */

/** The recommended response to one threat (or to the myth group). */
export interface ResolvedCounter {
  /** Counter units in preference order. The first is the primary pick. */
  units: UnitWithId[];
  /**
   * Plain-language tip: the counter plan's note, followed by the specialty
   * caveat when the threat's specialty shaped the recommendation.
   */
  note: string;
  /** True when a counterOverrides entry replaced the computed plan. */
  isOverride: boolean;
}

/** One enemy threat row: the unit, its default priority, and its counter. */
export interface ResolvedThreat {
  unit: UnitWithId;
  category: CategoryId;
  /** Default priority (1 = highest). Lower sorts first. */
  priority: number;
  counter: ResolvedCounter;
}

/**
 * Where a possible enemy myth unit comes from. `name` is what the UI prints
 * after "via": the minor god's name, or the building's name for a myth unit
 * that is not tied to a minor god.
 */
export type MythVia =
  | {
      kind: 'minorGod';
      /** The minor god's name. */
      name: string;
      id: MinorGodId;
      age: Age;
    }
  | {
      kind: 'building';
      /** The building's name, e.g. "Dock". */
      name: string;
      /** Whether one major god or the whole pantheon trains it there. */
      scope: 'god' | 'pantheon';
    };

/** One possible enemy myth unit. Always "possible" — minor gods are untracked. */
export interface ResolvedMythUnit {
  unit: UnitWithId;
  /** Every source of this unit: minor gods first, then buildings. */
  via: MythVia[];
  /** "high" if any contributing attribution is high-confidence research. */
  confidence: Confidence;
}

/** The full resolved matchup the UI renders. */
export interface ResolvedMatchup {
  player: GodWithId;
  opponent: GodWithId;
  gamePatch: string;
  /** Enemy threats, ordered by default priority. */
  threats: ResolvedThreat[];
  /** Possible enemy myth units, treated as one combined group. */
  mythUnits: ResolvedMythUnit[];
  /** The single counter for the whole myth group: the player's hero. */
  mythCounter: ResolvedCounter;
}

/** Optional inputs to a resolution. */
export interface ResolveOptions {
  /** Dataset override, mainly for tests; defaults to the bundled dataset. */
  data?: CounterData;
  /**
   * The user's pinned threat order for this opponent (FR-21). Pinned units
   * lead, in this order; the rest follow in default priority order.
   */
  pins?: UnitId[];
}

/* ---- catalog lookups ---------------------------------------------------- */

export function getGod(godId: GodId, data: CounterData = counterData): GodWithId {
  const god = data.gods[godId];
  if (!god) throw new Error(`Unknown god id: "${godId}"`);
  return { ...god, id: godId };
}

export function getUnit(unitId: UnitId, data: CounterData = counterData): UnitWithId {
  const unit = data.units[unitId];
  if (!unit) throw new Error(`Unknown unit id: "${unitId}"`);
  return { ...unit, id: unitId };
}

/**
 * A unit's specialty, read from its `counterRole`: what it is built to kill,
 * and the caveat to show. Undefined for a unit with no specialty.
 */
function specialtyOf(unit: Unit, data: CounterData): CounterSpecialty | undefined {
  return data.counterSpecialties[unit.counterRole];
}

/**
 * The category a unit is built to kill — `counterInfantry` -> infantry,
 * `counterRanged` -> ranged, `counterCavalry` -> cavalry — or null when its
 * `counterRole` gives it no specialty.
 */
export function unitSpecialty(
  unitId: UnitId,
  data: CounterData = counterData,
): CategoryId | null {
  return specialtyOf(getUnit(unitId, data), data)?.strongAgainst ?? null;
}

/**
 * Resolve a counterPlan role list against a pantheon roster: each role becomes
 * the roster's unit for that role. Roles the pantheon lacks are skipped (role
 * fallback), and a unit reached by more than one role is kept once. When
 * `avoid` is given, a role whose unit is of that category is skipped too (the
 * specialty filter). Shared by threat-counter and myth-counter resolution.
 */
function resolveRoles(
  roles: RosterRole[],
  roster: Pantheon['roster'],
  data: CounterData,
  avoid?: CategoryId,
): UnitWithId[] {
  const seen = new Set<UnitId>();
  const units: UnitWithId[] = [];
  for (const role of roles) {
    const unitId = roster[role];
    if (!unitId || seen.has(unitId)) continue;
    const unit = getUnit(unitId, data);
    if (unit.category === avoid) continue;
    seen.add(unitId);
    units.push(unit);
  }
  return units;
}

/* ---- resolution --------------------------------------------------------- */

/**
 * Resolve the counter for a single enemy threat unit (steps 3 + 4).
 * Not used for myth units — see `resolveMythCounter`.
 */
export function resolveCounter(
  playerGodId: GodId,
  threatUnitId: UnitId,
  data: CounterData = counterData,
): ResolvedCounter {
  const player = getGod(playerGodId, data);
  const threat = getUnit(threatUnitId, data);
  // A unit's own counterPlan replaces the plan of its category.
  const plan = threat.counterPlan ?? data.counterPlan[threat.category];
  if (!plan) throw new Error(`No counterPlan for category "${threat.category}"`);

  // Step 4: a player-god-specific override replaces the computed plan.
  const override = data.counterOverrides[playerGodId]?.[threatUnitId];
  if (override && override.length > 0) {
    return {
      units: override.map((id) => getUnit(id, data)),
      note: plan.note,
      isOverride: true,
    };
  }

  // Step 3: resolve each planned role through the player's roster.
  const roster = data.pantheons[player.pantheon]?.roster;
  if (!roster) throw new Error(`No roster for pantheon "${player.pantheon}"`);

  // Specialty filter: never answer a threat with the kind of unit it is built
  // to kill, as long as the roster has something else.
  const specialty = specialtyOf(threat, data);
  if (specialty) {
    const units = resolveRoles(plan.roles, roster, data, specialty.strongAgainst);
    if (units.length > 0) {
      return { units, note: `${plan.note} ${specialty.note}`, isOverride: false };
    }
    // Nothing survives the filter: fall through to the unfiltered list.
  }

  return { units: resolveRoles(plan.roles, roster, data), note: plan.note, isOverride: false };
}

/**
 * Resolve the counter for the enemy myth group: always the player's hero
 * (counterPlan.myth -> the `hero` roster role).
 */
export function resolveMythCounter(
  playerGodId: GodId,
  data: CounterData = counterData,
): ResolvedCounter {
  const player = getGod(playerGodId, data);
  const plan = data.counterPlan.myth;
  const roster = data.pantheons[player.pantheon]?.roster;
  if (!roster) throw new Error(`No roster for pantheon "${player.pantheon}"`);

  return { units: resolveRoles(plan.roles, roster, data), note: plan.note, isOverride: false };
}

/**
 * The opponent's threat entries — pantheon base units plus the god's unique
 * extras — sorted by default priority. Sort is stable, so on a priority tie
 * the pantheon base unit precedes the god-specific extra.
 */
function sortedThreatEntries(opponentGodId: GodId, data: CounterData): ThreatEntry[] {
  const opponent = getGod(opponentGodId, data);
  const base = data.pantheonThreats[opponent.pantheon] ?? [];
  const specific = data.godSpecificThreats[opponentGodId] ?? [];
  return [...base, ...specific].slice().sort((a, b) => a.priority - b.priority);
}

/**
 * Reorder threats so the user's pinned units lead, in pin order, with the
 * remaining threats following in default priority order. Pin ids that are not
 * threats for this matchup (stale pins) are ignored; no threat is dropped.
 */
function applyPinOrder(threats: ResolvedThreat[], pins: UnitId[]): ResolvedThreat[] {
  const seen = new Set<UnitId>();
  const pinned: ResolvedThreat[] = [];
  for (const unitId of pins) {
    if (seen.has(unitId)) continue;
    const threat = threats.find((t) => t.unit.id === unitId);
    if (threat) {
      pinned.push(threat);
      seen.add(unitId);
    }
  }
  const rest = threats.filter((t) => !seen.has(t.unit.id));
  return [...pinned, ...rest];
}

/**
 * Resolve the ordered enemy threat list for a matchup (steps 1 + 3 + 4).
 * A pin order in `options.pins`, when present, overrides the default
 * priority ordering (FR-21).
 */
export function resolveThreats(
  playerGodId: GodId,
  opponentGodId: GodId,
  options: ResolveOptions = {},
): ResolvedThreat[] {
  const data = options.data ?? counterData;
  const threats = sortedThreatEntries(opponentGodId, data).map((entry) => {
    const unit = getUnit(entry.unit, data);
    return {
      unit,
      category: unit.category,
      priority: entry.priority,
      counter: resolveCounter(playerGodId, entry.unit, data),
    };
  });

  return options.pins && options.pins.length > 0
    ? applyPinOrder(threats, options.pins)
    : threats;
}

/**
 * The opponent's threat units in default priority order — no counters, no
 * pins applied. Used by the customization UI to list reorderable threats.
 */
export function threatUnits(
  opponentGodId: GodId,
  data: CounterData = counterData,
): UnitWithId[] {
  return sortedThreatEntries(opponentGodId, data).map((entry) => getUnit(entry.unit, data));
}

/**
 * Resolve the opponent's possible myth units (step 2), in this order:
 *
 *  1. the myth units granted by every minor god the opponent can choose, in
 *     classical -> heroic -> mythic order;
 *  2. the myth units the opponent god itself trains at a building;
 *  3. the myth units every god of the opponent's pantheon trains at a building.
 *
 * A unit reachable through more than one source is listed once, at its first
 * position, with every source recorded in `via`.
 */
export function resolveMythUnits(
  opponentGodId: GodId,
  data: CounterData = counterData,
): ResolvedMythUnit[] {
  const opponent = getGod(opponentGodId, data);
  const choices = data.godMinorChoices[opponentGodId];
  if (!choices) throw new Error(`No minor-god choices for god "${opponentGodId}"`);

  const byUnit = new Map<UnitId, ResolvedMythUnit>();
  const add = (unitId: UnitId, via: MythVia, confidence: Confidence): void => {
    const existing = byUnit.get(unitId);
    if (existing) {
      existing.via.push(via);
      // Confidence is "high" if any contributing attribution is high.
      if (confidence === 'high') existing.confidence = 'high';
    } else {
      byUnit.set(unitId, { unit: getUnit(unitId, data), via: [via], confidence });
    }
  };

  const minorGodIds: MinorGodId[] = [
    ...choices.classical,
    ...choices.heroic,
    ...choices.mythic,
  ];
  for (const minorGodId of minorGodIds) {
    const minorGod = data.minorGods[minorGodId];
    if (!minorGod) throw new Error(`Unknown minor god id: "${minorGodId}"`);

    for (const unitId of minorGod.mythUnits) {
      add(
        unitId,
        { kind: 'minorGod', name: minorGod.name, id: minorGodId, age: minorGod.age },
        minorGod.confidence,
      );
    }
  }

  const addBuildingUnits = (
    entries: BuildingMythUnit[] | undefined,
    scope: 'god' | 'pantheon',
  ): void => {
    for (const entry of entries ?? []) {
      add(entry.unit, { kind: 'building', name: entry.building, scope }, entry.confidence);
    }
  };
  addBuildingUnits(data.godMythUnits[opponentGodId], 'god');
  addBuildingUnits(data.pantheonMythUnits[opponent.pantheon], 'pantheon');

  return [...byUnit.values()];
}

/** Resolve a complete matchup: enemy threats, myth group, and all counters. */
export function resolveMatchup(
  playerGodId: GodId,
  opponentGodId: GodId,
  options: ResolveOptions = {},
): ResolvedMatchup {
  const data = options.data ?? counterData;
  return {
    player: getGod(playerGodId, data),
    opponent: getGod(opponentGodId, data),
    gamePatch: data.gamePatch,
    threats: resolveThreats(playerGodId, opponentGodId, options),
    mythUnits: resolveMythUnits(opponentGodId, data),
    mythCounter: resolveMythCounter(playerGodId, data),
  };
}
