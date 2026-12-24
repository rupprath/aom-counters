/**
 * Proof script — run with `npm run prove`.
 *
 * Resolves the Zeus vs Set matchup entirely from counter-data.json and prints
 * it for eyeball verification, prints the counter-logic spot checks and the
 * mirror matchups, then sweeps the whole dataset:
 *
 *  - every pantheon x threat slot, counting recommendations that send the
 *    very unit type the enemy unit is built to kill (must be zero);
 *  - all 23 x 23 god pairs, confirming the engine and dataset stay consistent.
 *
 * Exits non-zero if either sweep finds a problem.
 */

import { counterData } from '../src/data/counterData';
import {
  resolveMatchup,
  resolveMythUnits,
  resolveCounter,
  unitSpecialty,
} from '../src/data/resolve';
import type { MythVia, ResolvedCounter } from '../src/data/resolve';
import type { GodId, PantheonId, UnitId } from '../src/data/schema';

const pad = (s: string, n: number): string =>
  s.length >= n ? s : s + ' '.repeat(n - s.length);

const rule = (label = ''): string =>
  label
    ? `── ${label} ${'─'.repeat(Math.max(0, 64 - label.length))}`
    : '─'.repeat(68);

const counterText = (c: ResolvedCounter): string =>
  c.units.map((u) => u.name).join(' + ') + (c.isOverride ? '  (override)' : '');

const viaText = (v: MythVia): string =>
  v.kind === 'minorGod' ? `${v.name} (${v.age})` : `${v.name} (${v.scope}-wide building)`;

const unitName = (id: UnitId): string => counterData.units[id]!.name;

/** Pantheon ids in dataset order, and one representative god for each. */
const pantheonIds: PantheonId[] = Object.keys(counterData.pantheons);
const godOf = (pantheon: PantheonId): GodId => {
  const god = Object.entries(counterData.gods).find(([, g]) => g.pantheon === pantheon);
  if (!god) throw new Error(`No god for pantheon "${pantheon}"`);
  return god[0];
};
const label = (pantheon: PantheonId): string => counterData.pantheons[pantheon]!.label;

/* ---- headline matchup --------------------------------------------------- */

console.log();
console.log('AoM: Retold Counter Companion — resolution proof');
console.log(
  `Dataset: patch ${counterData.gamePatch}  ·  schema v${counterData.schemaVersion}`,
);
console.log();

const m = resolveMatchup('zeus', 'set');

console.log(rule(`MATCHUP — ${m.player.name} vs ${m.opponent.name}`));
console.log(
  `Player:   ${m.player.name} (${counterData.pantheons[m.player.pantheon]!.label})`,
);
console.log(
  `Opponent: ${m.opponent.name} (${counterData.pantheons[m.opponent.pantheon]!.label})`,
);
console.log();

console.log(`ENEMY THREATS (${m.threats.length})  —  "they build"  /  counters  "you build"`);
for (const t of m.threats) {
  const cat = counterData.categories[t.category]!.label;
  console.log(
    `  P${t.priority}  ${pad(t.unit.name, 16)} ${pad(`[${cat}]`, 18)}` +
      `→  ${counterText(t.counter)}`,
  );
}
console.log();

console.log(`ENEMY MYTH UNITS (${m.mythUnits.length} possible)  —  one combined group`);
for (const my of m.mythUnits) {
  const via = my.via.map(viaText).join(', ');
  const conf = my.confidence === 'low' ? '  ·  low-confidence' : '';
  console.log(`  ${pad(my.unit.name, 18)} via ${via}${conf}`);
}
console.log(
  `  → countered by:  ${counterText(m.mythCounter)}  (beats every myth unit)`,
);
console.log();

/* ---- spot checks -------------------------------------------------------- */

console.log(rule('SPOT CHECKS — first pick per player pantheon'));

/** The primary recommendation each pantheon gets against one enemy unit. */
function spotCheck(threatId: UnitId): void {
  const specialty = unitSpecialty(threatId);
  const picks = pantheonIds.map((pantheon) => {
    const pick = resolveCounter(godOf(pantheon), threatId).units[0];
    return `${pick ? pick.name : '(none)'} [${label(pantheon)}]`;
  });
  console.log(
    `${unitName(threatId)} (${specialty ? `kills ${specialty}` : 'no specialty'}):\n` +
      `  ${picks.join(', ')}`,
  );
}

for (const threatId of [
  'gr_hypaspist',
  'gr_peltast',
  'gr_prodromos',
  'gr_hoplite',
  'no_throwing_axeman',
  'no_huskarl',
]) {
  spotCheck(threatId);
}
console.log();

console.log(rule('MIRROR MATCHUPS — same pantheon on both sides'));
for (const pantheon of pantheonIds) {
  const god = godOf(pantheon);
  const rows = resolveMatchup(god, god).threats.map(
    (t) => `${t.unit.name} → ${t.counter.units[0]?.name ?? '(none)'}`,
  );
  console.log(`${label(pantheon)}:  ${rows.join('  ·  ')}`);
}
console.log();

console.log(rule('OTHER CHECKS'));

// Role fallback: the Norse roster has no ranged role.
const fallback = resolveCounter(godOf('norse'), 'gr_hypaspist');
console.log(
  `Role fallback + specialty filter — Norse vs a Hypaspist [infantry, kills infantry]:\n` +
    `  counterInfantry and infantry are infantry units (filtered), Norse has no\n` +
    `  ranged role, so it falls through to: ${counterText(fallback)}`,
);
console.log();

// Myth de-duplication: Loki reaches the Mountain Giant via two minor gods.
const lokiMyth = resolveMythUnits('loki');
const giant = lokiMyth.find((x) => x.unit.id === 'no_mountain_giant')!;
console.log(
  `Myth de-duplication — Loki's possible myth units: ${lokiMyth.length}\n` +
    `  Mountain Giant credited via: ${giant.via.map((v) => v.name).join(' + ')} ` +
    `(merged confidence: ${giant.confidence})`,
);
console.log();

// Per-opponent pins: reorder the threat list (FR-21).
const pinned = resolveMatchup('zeus', 'set', {
  pins: ['eg_axeman', 'eg_spearman', 'eg_war_elephant'],
});
console.log(
  `Per-opponent pins — Zeus vs Set with Set pinned to\n` +
    `  [Axeman, Spearman, War Elephant]:\n` +
    `  threat order is now: ${pinned.threats.map((t) => t.unit.name).join(', ')}`,
);
console.log();

/* ---- specialty sweep ---------------------------------------------------- */

console.log(rule('SPECIALTY SWEEP'));

/**
 * Count the recommendations whose first pick is of the category the enemy
 * unit is built to kill, over every player pantheon and every threat slot.
 */
function sweepSpecialty(
  slots: { owner: string; unit: UnitId }[],
): { total: number; bad: string[] } {
  const bad: string[] = [];
  let total = 0;
  for (const pantheon of pantheonIds) {
    for (const slot of slots) {
      total++;
      const specialty = unitSpecialty(slot.unit);
      const pick = resolveCounter(godOf(pantheon), slot.unit).units[0];
      if (!pick) {
        bad.push(`${label(pantheon)} vs ${unitName(slot.unit)} (${slot.owner}): no counter`);
      } else if (specialty && pick.category === specialty) {
        bad.push(
          `${label(pantheon)} vs ${unitName(slot.unit)} (${slot.owner}): ` +
            `${pick.name} is ${pick.category}`,
        );
      }
    }
  }
  return { total, bad };
}

const pantheonSlots = pantheonIds.flatMap((pantheon) =>
  (counterData.pantheonThreats[pantheon] ?? []).map((t) => ({ owner: pantheon, unit: t.unit })),
);
const godSlots = Object.keys(counterData.gods).flatMap((god) =>
  (counterData.godSpecificThreats[god] ?? []).map((t) => ({ owner: god, unit: t.unit })),
);

const pantheonSweep = sweepSpecialty(pantheonSlots);
const godSweep = sweepSpecialty(godSlots);
console.log(
  `Pantheon threats:     ${pantheonSweep.bad.length} of ${pantheonSweep.total} ` +
    `recommend the type the threat is built to kill.`,
);
console.log(
  `God-specific threats: ${godSweep.bad.length} of ${godSweep.total} ` +
    `recommend the type the threat is built to kill.`,
);
const specialtyFailures = [...pantheonSweep.bad, ...godSweep.bad];
for (const f of specialtyFailures) console.log(`  - ${f}`);
if (specialtyFailures.length > 0) process.exitCode = 1;
console.log();

/* ---- full consistency sweep -------------------------------------------- */

console.log(rule('CONSISTENCY SWEEP'));
const godIds = Object.keys(counterData.gods);
let pairs = 0;
const failures: string[] = [];
for (const player of godIds) {
  for (const opponent of godIds) {
    pairs++;
    try {
      const r = resolveMatchup(player, opponent);
      if (r.threats.length === 0) failures.push(`${player} vs ${opponent}: no threats`);
      if (r.threats.some((t) => t.counter.units.length === 0)) {
        failures.push(`${player} vs ${opponent}: a threat has no counter`);
      }
      if (r.mythUnits.length === 0) failures.push(`${player} vs ${opponent}: no myth units`);
      if (r.mythCounter.units.length === 0) {
        failures.push(`${player} vs ${opponent}: no myth counter`);
      }
    } catch (err) {
      failures.push(`${player} vs ${opponent}: ${(err as Error).message}`);
    }
  }
}

if (failures.length === 0) {
  console.log(
    `Resolved all ${pairs} god pairs (${godIds.length} x ${godIds.length}) — ` +
      `no missing references, every matchup produced threats, a counter for each, ` +
      `myth units, and a myth counter.`,
  );
} else {
  console.log(`FAILURES (${failures.length} of ${pairs} pairs):`);
  for (const f of failures.slice(0, 20)) console.log(`  - ${f}`);
  process.exitCode = 1;
}
console.log();
