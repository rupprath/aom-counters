/**
 * Data-integrity guard over the real, bundled dataset and the image files it
 * points at. Nothing validates counter-data.json at runtime (it is cast to the
 * `CounterData` type), so a typo in an id, a role name or an image path would
 * otherwise only show up as a blank tile or a silently wrong recommendation.
 */

import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { counterData } from './counterData';
import type { CategoryId, CounterRole, RosterRole, UnitId } from './schema';

/**
 * Units still waiting for a screenshot: the app shows its placeholder for
 * them. When a unit's PNG lands in public/images/units/, remove its id from
 * this list (a test below fails until you do) and from the table in
 * public/images/README.md.
 */
const AWAITING_SCREENSHOT: UnitId[] = [
  // The 12 myth units added in 1.1.
  'gr_harpy',
  'no_troll',
  'no_fenris_wolf_brood',
  'at_centimanus',
  'jp_jorogumo',
  'jp_raiju',
  'jp_asura',
  'jp_onmoraki',
  'az_maquizcoatl',
  'az_chaneque',
  'az_ayotochtli',
  'az_tunkuluchu',
  // In the catalog but never displayed (see UNREFERENCED_UNITS).
  'jp_daimyo',
  'jp_bushi',
];

/** Units kept in the catalog that no roster, threat list or myth list uses. */
const UNREFERENCED_UNITS: UnitId[] = ['jp_daimyo', 'jp_bushi'];

const CATEGORIES: CategoryId[] = [
  'infantry',
  'ranged',
  'cavalry',
  'siege',
  'myth',
  'hero',
  'building',
];
const ROSTER_ROLES: RosterRole[] = [
  'infantry',
  'ranged',
  'cavalry',
  'siege',
  'hero',
  'counterInfantry',
  'counterRanged',
  'counterCavalry',
];
const COUNTER_ROLES: CounterRole[] = [
  'general',
  'counterInfantry',
  'counterRanged',
  'counterCavalry',
  'antiBuilding',
  'antiMyth',
];

/** The folder the dataset's image paths are relative to. */
const PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url));

/** A section's real entries: keys beginning with `_` are documentation. */
function entries<T>(section: Record<string, T>): [string, T][] {
  return Object.entries(section).filter(([key]) => !key.startsWith('_'));
}

/** Ids of the PNG files in an image folder. */
function imageIds(folder: 'units' | 'gods'): string[] {
  return readdirSync(`${PUBLIC_DIR}images/${folder}`)
    .filter((file) => file.endsWith('.png'))
    .map((file) => file.slice(0, -'.png'.length));
}

const { units, gods, pantheons, minorGods } = counterData;
const unitIds = new Set(Object.keys(units));
const godIds = new Set(Object.keys(gods));
const pantheonIds = new Set(entries(pantheons).map(([id]) => id));
const minorGodIds = new Set(Object.keys(minorGods));

/** Every place the dataset names a unit, as [where, unit id] pairs. */
function unitReferences(): [string, UnitId][] {
  const refs: [string, UnitId][] = [];
  for (const [pantheon, { roster }] of entries(pantheons)) {
    for (const [role, unitId] of Object.entries(roster)) {
      refs.push([`pantheons.${pantheon}.roster.${role}`, unitId]);
    }
  }
  for (const [pantheon, list] of entries(counterData.pantheonThreats)) {
    for (const entry of list) refs.push([`pantheonThreats.${pantheon}`, entry.unit]);
  }
  for (const [god, list] of entries(counterData.godSpecificThreats)) {
    for (const entry of list) refs.push([`godSpecificThreats.${god}`, entry.unit]);
  }
  for (const [minorGod, { mythUnits }] of entries(minorGods)) {
    for (const unitId of mythUnits) refs.push([`minorGods.${minorGod}.mythUnits`, unitId]);
  }
  for (const [god, list] of entries(counterData.godMythUnits)) {
    for (const entry of list) refs.push([`godMythUnits.${god}`, entry.unit]);
  }
  for (const [pantheon, list] of entries(counterData.pantheonMythUnits)) {
    for (const entry of list) refs.push([`pantheonMythUnits.${pantheon}`, entry.unit]);
  }
  for (const [god, byThreat] of entries(counterData.counterOverrides)) {
    for (const [threat, counters] of Object.entries(byThreat)) {
      refs.push([`counterOverrides.${god} (threat)`, threat]);
      for (const unitId of counters) refs.push([`counterOverrides.${god}.${threat}`, unitId]);
    }
  }
  return refs;
}

describe('counter-data.json — references', () => {
  it('has the expected catalog sizes', () => {
    expect(pantheonIds.size).toBe(7);
    expect(godIds.size).toBe(23);
    expect(minorGodIds.size).toBe(69);
  });

  it('only references unit ids that exist', () => {
    const missing = unitReferences().filter(([, unitId]) => !unitIds.has(unitId));
    expect(missing).toEqual([]);
  });

  it('only references god ids that exist', () => {
    const refs: [string, string][] = [
      ...entries(units).flatMap(([id, unit]): [string, string][] =>
        unit.uniqueTo ? [[`units.${id}.uniqueTo`, unit.uniqueTo]] : [],
      ),
      ...entries(counterData.godMinorChoices).map(([id]): [string, string] => [
        'godMinorChoices',
        id,
      ]),
      ...entries(counterData.godSpecificThreats).map(([id]): [string, string] => [
        'godSpecificThreats',
        id,
      ]),
      ...entries(counterData.godMythUnits).map(([id]): [string, string] => ['godMythUnits', id]),
      ...entries(counterData.counterOverrides).map(([id]): [string, string] => [
        'counterOverrides',
        id,
      ]),
    ];
    expect(refs.filter(([, godId]) => !godIds.has(godId))).toEqual([]);
  });

  it('gives every major god its minor-god choices, all of which exist', () => {
    const problems: string[] = [];
    for (const godId of godIds) {
      const choices = counterData.godMinorChoices[godId];
      if (!choices) {
        problems.push(`${godId}: no godMinorChoices`);
        continue;
      }
      for (const age of ['classical', 'heroic', 'mythic'] as const) {
        if (choices[age].length !== 2) problems.push(`${godId}.${age}: not 2 choices`);
        for (const minorGodId of choices[age]) {
          const minorGod = minorGods[minorGodId];
          const where = `${godId}.${age}: ${minorGodId}`;
          if (!minorGod) problems.push(`${where} does not exist`);
          else if (minorGod.age !== age) problems.push(`${where} is ${minorGod.age}`);
          else if (minorGod.pantheon !== gods[godId]!.pantheon) {
            problems.push(`${where} is ${minorGod.pantheon}`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('only references pantheon ids that exist', () => {
    const refs: [string, string][] = [
      ...entries(gods).map(([id, god]): [string, string] => [`gods.${id}`, god.pantheon]),
      ...entries(units).map(([id, unit]): [string, string] => [`units.${id}`, unit.pantheon]),
      ...entries(minorGods).map(([id, m]): [string, string] => [`minorGods.${id}`, m.pantheon]),
      ...entries(counterData.pantheonThreats).map(([id]): [string, string] => [
        'pantheonThreats',
        id,
      ]),
      ...entries(counterData.pantheonMythUnits).map(([id]): [string, string] => [
        'pantheonMythUnits',
        id,
      ]),
    ];
    expect(refs.filter(([, pantheonId]) => !pantheonIds.has(pantheonId))).toEqual([]);
  });

  it('lists every pantheon in pantheonThreats and pantheonMythUnits', () => {
    for (const pantheonId of pantheonIds) {
      expect(counterData.pantheonThreats[pantheonId], pantheonId).toBeInstanceOf(Array);
      expect(counterData.pantheonMythUnits[pantheonId], pantheonId).toBeInstanceOf(Array);
    }
  });

  it('only lists myth units as myth units, and of the right pantheon', () => {
    const problems: string[] = [];
    const check = (where: string, unitId: UnitId, pantheon: string) => {
      const unit = units[unitId];
      if (!unit) return; // reported by the unit-id test
      if (!unit.isMyth) problems.push(`${where}: ${unitId} is not a myth unit`);
      if (unit.pantheon !== pantheon) problems.push(`${where}: ${unitId} is ${unit.pantheon}`);
    };
    for (const [id, minorGod] of entries(minorGods)) {
      for (const unitId of minorGod.mythUnits) check(`minorGods.${id}`, unitId, minorGod.pantheon);
    }
    for (const [godId, list] of entries(counterData.godMythUnits)) {
      const pantheon = gods[godId]?.pantheon;
      if (!pantheon) continue; // reported by the god-id test
      for (const entry of list) check(`godMythUnits.${godId}`, entry.unit, pantheon);
    }
    for (const [pantheonId, list] of entries(counterData.pantheonMythUnits)) {
      for (const entry of list) check(`pantheonMythUnits.${pantheonId}`, entry.unit, pantheonId);
    }
    expect(problems).toEqual([]);
  });

  it('uses every catalog unit somewhere, bar the known unreferenced ones', () => {
    const referenced = new Set(unitReferences().map(([, unitId]) => unitId));
    const orphans = [...unitIds].filter((id) => !referenced.has(id));
    expect(orphans.sort()).toEqual([...UNREFERENCED_UNITS].sort());
  });
});

describe('counter-data.json — typed values', () => {
  it('gives every unit a known category and counterRole', () => {
    const problems = entries(units)
      .filter(
        ([, unit]) =>
          !CATEGORIES.includes(unit.category) || !COUNTER_ROLES.includes(unit.counterRole),
      )
      .map(([id, unit]) => `${id}: ${unit.category} / ${unit.counterRole}`);
    expect(problems).toEqual([]);
  });

  it('flags exactly the myth-category units as isMyth', () => {
    const problems = entries(units)
      .filter(([, unit]) => unit.isMyth !== (unit.category === 'myth'))
      .map(([id]) => id);
    expect(problems).toEqual([]);
  });

  it('maps the three specialised counterRoles to the category they kill', () => {
    const specialties = entries(counterData.counterSpecialties).map(
      ([role, specialty]): [string, CategoryId | undefined] => [role, specialty?.strongAgainst],
    );
    expect(specialties.sort()).toEqual([
      ['counterCavalry', 'cavalry'],
      ['counterInfantry', 'infantry'],
      ['counterRanged', 'ranged'],
    ]);
  });

  it('has a counterPlan with known roles for every category', () => {
    for (const category of CATEGORIES) {
      const plan = counterData.counterPlan[category];
      expect(plan, category).toBeDefined();
      expect(plan.roles.length, category).toBeGreaterThan(0);
      expect(plan.roles.filter((role) => !ROSTER_ROLES.includes(role)), category).toEqual([]);
      expect(plan.note.length, category).toBeGreaterThan(0);
    }
  });

  it('ships the approved counterPlan fallback chains', () => {
    const roles = (category: CategoryId) => counterData.counterPlan[category].roles;
    expect(roles('infantry')).toEqual(['counterInfantry', 'ranged', 'infantry', 'cavalry']);
    expect(roles('ranged')).toEqual(['counterRanged', 'cavalry', 'infantry']);
    expect(roles('cavalry')).toEqual(['counterCavalry', 'infantry', 'ranged']);
    expect(roles('siege')).toEqual(['cavalry', 'counterInfantry', 'infantry']);
    expect(roles('myth')).toEqual(['hero']);
    expect(roles('hero')).toEqual(['infantry', 'ranged', 'cavalry']);
    expect(roles('building')).toEqual(['siege']);
  });

  it('only uses known roles in rosters and per-unit counter plans', () => {
    const problems: string[] = [];
    for (const [pantheonId, { roster }] of entries(pantheons)) {
      for (const role of Object.keys(roster)) {
        if (!ROSTER_ROLES.includes(role as RosterRole)) problems.push(`${pantheonId}: ${role}`);
      }
      // The myth group is always answered by the hero role.
      if (!roster.hero) problems.push(`${pantheonId}: no hero`);
    }
    for (const [id, unit] of entries(units)) {
      for (const role of unit.counterPlan?.roles ?? []) {
        if (!ROSTER_ROLES.includes(role)) problems.push(`units.${id}.counterPlan: ${role}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('carries the patch this dataset was audited against', () => {
    expect(counterData.gamePatch).toBe('19.18883');
    expect(counterData.lastUpdated).toBe('2026-12-24');
  });
});

describe('counter-data.json — images', () => {
  it('stores every unit image as images/units/<id>.png', () => {
    const wrong = entries(units)
      .filter(([id, unit]) => unit.image !== `images/units/${id}.png`)
      .map(([id, unit]) => `${id}: ${unit.image}`);
    expect(wrong).toEqual([]);
  });

  it('stores every god portrait as images/gods/<id>.png', () => {
    const wrong = entries(gods)
      .filter(([id, god]) => god.portrait !== `images/gods/${id}.png`)
      .map(([id, god]) => `${id}: ${god.portrait}`);
    expect(wrong).toEqual([]);
  });

  it('keeps the awaiting-screenshot allowlist current', () => {
    // Real units only, each listed once.
    expect(AWAITING_SCREENSHOT.filter((id) => !unitIds.has(id))).toEqual([]);
    expect(new Set(AWAITING_SCREENSHOT).size).toBe(AWAITING_SCREENSHOT.length);
    // A unit whose PNG has landed is no longer waiting.
    const arrived = AWAITING_SCREENSHOT.filter((id) =>
      existsSync(`${PUBLIC_DIR}images/units/${id}.png`),
    );
    expect(
      arrived,
      'these units now have a screenshot: remove them from AWAITING_SCREENSHOT',
    ).toEqual([]);
  });

  it('has an image file for every unit, bar those awaiting a screenshot', () => {
    const missing = entries(units)
      .filter(([id]) => !AWAITING_SCREENSHOT.includes(id))
      .filter(([, unit]) => !existsSync(`${PUBLIC_DIR}${unit.image}`))
      .map(([id]) => id);
    expect(missing).toEqual([]);
  });

  it('has a portrait file for every god', () => {
    const missing = entries(gods)
      .filter(([, god]) => !existsSync(`${PUBLIC_DIR}${god.portrait}`))
      .map(([id]) => id);
    expect(missing).toEqual([]);
  });

  it('has no unit or god image file that the dataset does not reference', () => {
    expect(imageIds('units').filter((id) => !unitIds.has(id))).toEqual([]);
    expect(imageIds('gods').filter((id) => !godIds.has(id))).toEqual([]);
  });
});
