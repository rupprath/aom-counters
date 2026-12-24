import { describe, expect, it } from 'vitest';
import { counterData } from './counterData';
import {
  getUnit,
  resolveCounter,
  resolveMatchup,
  resolveMythCounter,
  resolveMythUnits,
  resolveThreats,
  threatUnits,
  unitSpecialty,
} from './resolve';
import type {
  CategoryId,
  CounterData,
  CounterRole,
  GodId,
  PantheonId,
  UnitId,
} from './schema';

/** Map a list of resolved units/threats down to their ids for terse asserts. */
const ids = <T extends { id: string }>(xs: T[]): string[] => xs.map((x) => x.id);

/** A private copy of the bundled dataset that a test may reshape freely. */
const cloneData = (): CounterData => structuredClone(counterData);

/** Every major god of a pantheon. */
const godsOf = (pantheon: PantheonId): GodId[] =>
  Object.entries(counterData.gods)
    .filter(([, god]) => god.pantheon === pantheon)
    .map(([id]) => id);

const PANTHEONS: PantheonId[] = [
  'greek',
  'egyptian',
  'norse',
  'atlantean',
  'chinese',
  'japanese',
  'aztec',
];

describe('Zeus vs Set — the worked example', () => {
  const matchup = resolveMatchup('zeus', 'set');

  it('identifies both gods and the data patch', () => {
    expect(matchup.player.name).toBe('Zeus');
    expect(matchup.opponent.name).toBe('Set');
    expect(matchup.player.pantheon).toBe('greek');
    expect(matchup.opponent.pantheon).toBe('egyptian');
    expect(matchup.gamePatch).toBe('19.18883');
  });

  it('lists the 8 Egyptian threats in default priority order', () => {
    // Set has no godSpecificThreats, so this is exactly the Egyptian roster.
    expect(ids(matchup.threats.map((t) => t.unit))).toEqual([
      'eg_spearman',
      'eg_chariot_archer',
      'eg_camel_rider',
      'eg_axeman',
      'eg_slinger',
      'eg_war_elephant',
      'eg_catapult',
      'eg_siege_tower',
    ]);
    expect(matchup.threats.map((t) => t.priority)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('counters each threat with the right Greek units', () => {
    const counterOf = (unitId: string) =>
      ids(matchup.threats.find((t) => t.unit.id === unitId)!.counter.units);

    // infantry -> counterInfantry, ranged, infantry, cavalry.
    // The Spearman kills cavalry, so the Hippeus is left out.
    expect(counterOf('eg_spearman')).toEqual(['gr_hypaspist', 'gr_toxotes', 'gr_hoplite']);
    // The Axeman kills infantry, so no Greek infantry is sent against it.
    expect(counterOf('eg_axeman')).toEqual(['gr_toxotes', 'gr_hippeus']);
    // ranged -> counterRanged, cavalry, infantry.
    expect(counterOf('eg_chariot_archer')).toEqual(['gr_peltast', 'gr_hippeus', 'gr_hoplite']);
    // The Slinger kills ranged soldiers, so the Peltast is left out.
    expect(counterOf('eg_slinger')).toEqual(['gr_hippeus', 'gr_hoplite']);
    // cavalry -> counterCavalry, infantry, ranged.
    // The Camel Rider kills cavalry, so the Prodromos is left out.
    expect(counterOf('eg_camel_rider')).toEqual(['gr_hoplite', 'gr_toxotes']);
    // The War Elephant is category cavalry with no specialty.
    expect(counterOf('eg_war_elephant')).toEqual(['gr_prodromos', 'gr_hoplite', 'gr_toxotes']);
    // siege -> cavalry, counterInfantry, infantry.
    expect(counterOf('eg_catapult')).toEqual(['gr_hippeus', 'gr_hypaspist', 'gr_hoplite']);
    expect(counterOf('eg_siege_tower')).toEqual(['gr_hippeus', 'gr_hypaspist', 'gr_hoplite']);
  });

  it('carries the plain-language tip on each counter', () => {
    const spear = matchup.threats.find((t) => t.unit.id === 'eg_spearman')!;
    expect(spear.counter.note).toMatch(/counter-infantry/i);
    expect(spear.counter.isOverride).toBe(false);
  });

  it('computes the 7 possible Set myth units', () => {
    expect(ids(matchup.mythUnits.map((m) => m.unit))).toEqual([
      'eg_wadjet', // Ptah (classical)
      'eg_anubite', // Anubis (classical)
      'eg_scarab', // Sekhmet (heroic)
      'eg_scorpion_man', // Nephthys (heroic)
      'eg_avenger', // Horus (mythic)
      'eg_phoenix', // Thoth (mythic)
      'eg_leviathan', // Dock, every Egyptian god
    ]);
  });

  it('annotates each myth unit with the minor god that grants it', () => {
    const wadjet = matchup.mythUnits.find((m) => m.unit.id === 'eg_wadjet')!;
    expect(wadjet.via).toEqual([
      { kind: 'minorGod', name: 'Ptah', id: 'ptah', age: 'classical' },
    ]);
    // Every myth unit the app shows is "possible" (a myth unit by data flag).
    for (const m of matchup.mythUnits) expect(m.unit.isMyth).toBe(true);
  });

  it('counters the whole myth group with the Greek Hero', () => {
    expect(ids(matchup.mythCounter.units)).toEqual(['gr_hero']);
    expect(matchup.mythCounter.note).toMatch(/hero/i);
  });
});

describe('role fallback — pantheons missing a counterPlan role', () => {
  it('skips the infantry role the Egyptian roster lacks', () => {
    // counterPlan.cavalry = [counterCavalry, infantry, ranged]. The Egyptian
    // roster has no `infantry` role, so the list jumps to the ranged unit.
    const counter = resolveCounter('set', 'no_jarl'); // Jarl: cavalry, no specialty
    expect(ids(counter.units)).toEqual(['eg_spearman', 'eg_chariot_archer']);
  });

  it('skips the ranged role the Norse roster lacks', () => {
    // counterPlan.infantry = [counterInfantry, ranged, infantry, cavalry].
    const counter = resolveCounter('odin', 'gr_hoplite'); // Hoplite: no specialty
    expect(ids(counter.units)).toEqual([
      'no_throwing_axeman',
      'no_ulfsark',
      'no_raiding_cavalry',
    ]);
  });

  it('lists a unit once when two roles resolve to it', () => {
    // The Chinese Fire Archer fills both counterInfantry and ranged.
    const counter = resolveCounter('fuxi', 'gr_hoplite');
    expect(ids(counter.units)).toEqual([
      'ch_fire_archer',
      'ch_dao_swordsman',
      'ch_white_horse_cavalry',
    ]);
  });
});

describe('specialty filter — never send what the threat is built to kill', () => {
  it('reads the specialty from the threat unit\'s counterRole', () => {
    expect(unitSpecialty('gr_hypaspist')).toBe('infantry'); // counterInfantry
    expect(unitSpecialty('gr_peltast')).toBe('ranged'); // counterRanged
    expect(unitSpecialty('gr_prodromos')).toBe('cavalry'); // counterCavalry
    // Every other counterRole means no specialty.
    expect(unitSpecialty('gr_hoplite')).toBeNull(); // general
    expect(unitSpecialty('gr_petrobolos')).toBeNull(); // antiBuilding
    expect(unitSpecialty('gr_hero')).toBeNull(); // antiMyth
  });

  it('skips roles whose unit is of the category the threat kills', () => {
    // Hypaspist kills infantry: the Greek counterInfantry (Hypaspist) and
    // infantry (Hoplite) roles are both infantry units and are skipped.
    expect(ids(resolveCounter('zeus', 'gr_hypaspist').units)).toEqual([
      'gr_toxotes',
      'gr_hippeus',
    ]);
    // Peltast kills ranged soldiers: the Greek counterRanged (Peltast) is skipped.
    expect(ids(resolveCounter('zeus', 'gr_peltast').units)).toEqual([
      'gr_hippeus',
      'gr_hoplite',
    ]);
    // Prodromos kills cavalry: the Greek counterCavalry (Prodromos) is skipped.
    expect(ids(resolveCounter('zeus', 'gr_prodromos').units)).toEqual([
      'gr_hoplite',
      'gr_toxotes',
    ]);
  });

  it('keeps a counter-role unit that is not of the killed category', () => {
    // The Atlantean counterInfantry unit is the Cheiroballista (category
    // siege), so it stays the answer to an infantry-killer.
    expect(resolveCounter('kronos', 'gr_hypaspist').units[0]!.id).toBe('at_cheiroballista');
    // The Norse counterRanged unit is the Huskarl (infantry), so it stays the
    // answer to an archer-killer.
    expect(resolveCounter('odin', 'gr_peltast').units[0]!.id).toBe('no_huskarl');
  });

  it('leaves a threat with no specialty on the unfiltered plan', () => {
    expect(ids(resolveCounter('zeus', 'gr_hoplite').units)).toEqual([
      'gr_hypaspist',
      'gr_toxotes',
      'gr_hoplite',
      'gr_hippeus',
    ]);
  });

  it('adds the specialty caveat to the tip only when the filter applied', () => {
    const plan = counterData.counterPlan.infantry.note;
    const caveat = counterData.counterSpecialties.counterInfantry!.note;
    expect(resolveCounter('zeus', 'gr_hoplite').note).toBe(plan);
    expect(resolveCounter('zeus', 'gr_hypaspist').note).toBe(`${plan} ${caveat}`);
    expect(caveat).toMatch(/built to kill infantry/i);
  });

  it('falls back to the unfiltered list when nothing survives the filter', () => {
    // A Norse roster reduced to infantry only: against an infantry-killer
    // every role is filtered out, so the engine must still give an answer.
    const data = cloneData();
    data.pantheons.norse!.roster = {
      infantry: 'no_ulfsark',
      counterInfantry: 'no_throwing_axeman',
      hero: 'no_hersir',
    };
    const counter = resolveCounter('odin', 'gr_hypaspist', data);
    expect(ids(counter.units)).toEqual(['no_throwing_axeman', 'no_ulfsark']);
    // The caveat would contradict the only possible answer, so it is left off.
    expect(counter.note).toBe(data.counterPlan.infantry.note);
    expect(counter.isOverride).toBe(false);
  });

  it('never recommends the killed category across every pantheon pair', () => {
    // The full sweep: every player pantheon against every threat slot of
    // every pantheon, plus every god-specific threat.
    const threatIds = new Set<UnitId>();
    for (const pantheon of PANTHEONS) {
      for (const entry of counterData.pantheonThreats[pantheon]!) threatIds.add(entry.unit);
    }
    for (const godId of Object.keys(counterData.gods)) {
      for (const entry of counterData.godSpecificThreats[godId] ?? []) {
        threatIds.add(entry.unit);
      }
    }
    expect(threatIds.size).toBe(60); // 56 pantheon slots + 4 Greek Fortress units

    // The rule, restated here so the sweep does not lean on the engine's own
    // reading of the dataset.
    const killedBy: Partial<Record<CounterRole, CategoryId>> = {
      counterInfantry: 'infantry',
      counterRanged: 'ranged',
      counterCavalry: 'cavalry',
    };

    const offenders: string[] = [];
    let specialists = 0;
    for (const threatId of threatIds) {
      const specialty = killedBy[getUnit(threatId).counterRole];
      if (specialty) specialists++;
      for (const playerGod of Object.keys(counterData.gods)) {
        const pick = resolveCounter(playerGod, threatId).units[0];
        if (!pick) offenders.push(`${playerGod} vs ${threatId}: no counter`);
        else if (specialty && pick.category === specialty) {
          offenders.push(`${playerGod} vs ${threatId}: ${pick.id} is ${pick.category}`);
        }
      }
    }
    expect(offenders).toEqual([]);
    // The sweep is not vacuous: specialised threats exist.
    expect(specialists).toBeGreaterThan(0);
  });
});

describe('per-unit counter plan', () => {
  it('answers the Throwing Axeman with cavalry, then ranged', () => {
    // Its own plan [cavalry, ranged] replaces counterPlan.infantry.
    expect(ids(resolveCounter('zeus', 'no_throwing_axeman').units)).toEqual([
      'gr_hippeus',
      'gr_toxotes',
    ]);
    // Norse has no ranged role, so only the cavalry unit is left.
    expect(ids(resolveCounter('odin', 'no_throwing_axeman').units)).toEqual([
      'no_raiding_cavalry',
    ]);
    for (const godId of Object.keys(counterData.gods)) {
      expect(resolveCounter(godId, 'no_throwing_axeman').units[0]!.category).toBe('cavalry');
    }
  });

  it('uses the unit plan\'s own tip', () => {
    const note = resolveCounter('zeus', 'no_throwing_axeman').note;
    expect(note).toContain(counterData.units.no_throwing_axeman!.counterPlan!.note);
    expect(note).not.toContain(counterData.counterPlan.infantry.note);
  });

  it('replaces the category plan for that unit only', () => {
    const data = cloneData();
    data.units.gr_hoplite!.counterPlan = { roles: ['cavalry'], note: 'Ride it down.' };
    const hoplite = resolveCounter('set', 'gr_hoplite', data);
    expect(ids(hoplite.units)).toEqual(['eg_camel_rider']);
    expect(hoplite.note).toBe('Ride it down.');
    // Another infantry unit still gets the category plan.
    expect(resolveCounter('set', 'gr_myrmidon', data).units[0]!.id).toBe('eg_axeman');
  });

  it('still applies the specialty filter to a unit plan', () => {
    const data = cloneData();
    data.units.gr_hypaspist!.counterPlan = { roles: ['infantry', 'cavalry'], note: 'Test.' };
    // Hypaspist kills infantry, so the Hoplite is skipped despite leading the plan.
    expect(ids(resolveCounter('zeus', 'gr_hypaspist', data).units)).toEqual(['gr_hippeus']);
  });
});

describe('counterOverrides — the player-god exception', () => {
  it('wins over the category plan, the unit plan, and the specialty filter', () => {
    const data = cloneData();
    data.counterOverrides = {
      zeus: {
        gr_hypaspist: ['gr_hoplite'], // infantry against an infantry-killer
        no_throwing_axeman: ['gr_peltast'], // a unit with its own plan
      },
    };
    const hypaspist = resolveCounter('zeus', 'gr_hypaspist', data);
    expect(ids(hypaspist.units)).toEqual(['gr_hoplite']);
    expect(hypaspist.isOverride).toBe(true);

    const axeman = resolveCounter('zeus', 'no_throwing_axeman', data);
    expect(ids(axeman.units)).toEqual(['gr_peltast']);
    expect(axeman.isOverride).toBe(true);

    // Another god of the same pantheon is unaffected.
    const poseidon = resolveCounter('poseidon', 'gr_hypaspist', data);
    expect(poseidon.units[0]!.id).toBe('gr_toxotes');
    expect(poseidon.isOverride).toBe(false);
  });
});

describe('spot checks — the approved recommendation table', () => {
  /** Enemy unit -> the first pick expected for each player pantheon. */
  const expected: Record<UnitId, Record<PantheonId, UnitId>> = {
    gr_hypaspist: {
      greek: 'gr_toxotes',
      egyptian: 'eg_chariot_archer',
      norse: 'no_raiding_cavalry',
      atlantean: 'at_cheiroballista',
      chinese: 'ch_fire_archer',
      japanese: 'jp_yumi_archer',
      aztec: 'az_tequihua_archer',
    },
    gr_peltast: {
      greek: 'gr_hippeus',
      egyptian: 'eg_camel_rider',
      norse: 'no_huskarl',
      atlantean: 'at_turma',
      chinese: 'ch_white_horse_cavalry',
      japanese: 'jp_shinobi',
      aztec: 'az_coyote_warrior',
    },
    gr_prodromos: {
      greek: 'gr_hoplite',
      egyptian: 'eg_spearman',
      norse: 'no_hirdman',
      atlantean: 'at_katapeltes',
      chinese: 'ch_ge_halberdier',
      japanese: 'jp_yari_spearman',
      aztec: 'az_tlamanih_spearman',
    },
    // No specialty: unchanged from 1.0.
    gr_hoplite: {
      greek: 'gr_hypaspist',
      egyptian: 'eg_axeman',
      norse: 'no_throwing_axeman',
    },
    no_throwing_axeman: {
      greek: 'gr_hippeus',
      egyptian: 'eg_camel_rider',
      norse: 'no_raiding_cavalry',
    },
    no_huskarl: {
      greek: 'gr_hypaspist',
      chinese: 'ch_dao_swordsman',
    },
  };

  for (const [threatId, byPantheon] of Object.entries(expected)) {
    it(`recommends the approved unit against the ${getUnit(threatId).name}`, () => {
      for (const [pantheon, counterId] of Object.entries(byPantheon)) {
        for (const godId of godsOf(pantheon)) {
          expect(
            resolveCounter(godId, threatId).units[0]!.id,
            `${godId} vs ${threatId}`,
          ).toBe(counterId);
        }
      }
    });
  }
});

describe('myth units from minor gods', () => {
  /** The audited minor god -> myth unit rows (the 1.1 corrections + Heimdall). */
  const audited: Record<string, UnitId[]> = {
    hephaestus: ['gr_colossus'],
    dionysus: ['gr_hydra'],
    nephthys: ['eg_scorpion_man'],
    forseti: ['no_troll'],
    heimdall: ['no_einheri'],
    tyr: ['no_fenris_wolf_brood'],
    njord: ['no_mountain_giant'],
    helios: ['at_centimanus'],
    atlas: ['at_argus'],
    hekate: ['at_lampades'],
    hyperion: ['at_satyr'],
    houtu: ['ch_qiongqi'],
    rushou: ['ch_baihu'],
    ame_no_uzume: ['jp_kamaitachi'],
    inari_okami: ['jp_jorogumo'],
    raijin: ['jp_raiju'],
    fujin: ['jp_oni'],
    okuninushi: ['jp_onmoraki'],
    takemikazuchi: ['jp_asura'],
    patecatl: ['az_centzon_totochtin'],
    malinalxochitl: ['az_maquizcoatl'],
    huehuecoyotl: ['az_chaneque'],
    coatlicue: ['az_ayotochtli'],
    coyolxauhqui: ['az_tzitzimitl'],
    tlaloc: ['az_ahuizotl'],
    mictlantecuhtli: ['az_tunkuluchu'],
  };

  it('resolves every audited minor god to its myth unit', () => {
    for (const [minorGodId, unitIds] of Object.entries(audited)) {
      expect(counterData.minorGods[minorGodId]!.mythUnits, minorGodId).toEqual(unitIds);

      // ...and every major god offered that minor god lists the unit, via it.
      const offeredBy = Object.entries(counterData.godMinorChoices).filter(([, choices]) =>
        [...choices.classical, ...choices.heroic, ...choices.mythic].includes(minorGodId),
      );
      expect(offeredBy.length, `${minorGodId} is offered by a major god`).toBeGreaterThan(0);
      for (const [godId] of offeredBy) {
        const myth = resolveMythUnits(godId);
        for (const unitId of unitIds) {
          const entry = myth.find((m) => m.unit.id === unitId);
          expect(entry, `${godId} lists ${unitId}`).toBeDefined();
          expect(
            entry!.via.some((v) => v.kind === 'minorGod' && v.id === minorGodId),
            `${godId}: ${unitId} via ${minorGodId}`,
          ).toBe(true);
        }
      }
    }
  });

  it('never lists the Pixiu, Rushou\'s non-combat myth unit', () => {
    const names = Object.values(counterData.units).map((u) => u.name);
    expect(names).not.toContain('Pixiu');
    expect(counterData.minorGods.rushou!.mythUnits).toEqual(['ch_baihu']);
  });

  it('lists a unit once even when several minor gods grant it', () => {
    // Loki: Njord AND Hel both grant the Mountain Giant. It must appear once,
    // at Njord's (earlier) position, crediting both sources.
    const myth = resolveMythUnits('loki');
    expect(ids(myth.map((m) => m.unit))).toEqual([
      'no_troll', // Forseti (classical)
      'no_einheri', // Heimdall (classical)
      'no_battle_boar', // Bragi (heroic)
      'no_mountain_giant', // Njord (heroic) + Hel (mythic)
      'no_fenris_wolf_brood', // Tyr (mythic)
      'no_frost_giant', // Hel (mythic)
      'no_fire_giant', // Hel (mythic)
      'no_kraken', // Dock, every Norse god
      'no_jormun_elver', // Dock, every Norse god
    ]);

    const mountainGiant = myth.find((m) => m.unit.id === 'no_mountain_giant')!;
    expect(mountainGiant.via.map((v) => v.name)).toEqual(['Njord', 'Hel']);
  });

  it('upgrades confidence to high when any source is high', () => {
    // Njord's attribution is low-confidence, Hel's is high. Merged: high.
    expect(counterData.minorGods.njord!.confidence).toBe('low');
    expect(counterData.minorGods.hel!.confidence).toBe('high');
    const giant = resolveMythUnits('loki').find((m) => m.unit.id === 'no_mountain_giant')!;
    expect(giant.confidence).toBe('high');
  });
});

describe('myth units that do not come from a minor god', () => {
  /** Pantheon -> the myth units every one of its gods trains, and where. */
  const pantheonWide: Record<PantheonId, [UnitId, string][]> = {
    greek: [
      ['gr_scylla', 'Dock'],
      ['gr_carcinos', 'Dock'],
    ],
    egyptian: [['eg_leviathan', 'Dock']],
    norse: [
      ['no_kraken', 'Dock'],
      ['no_jormun_elver', 'Dock'],
    ],
    atlantean: [
      ['at_nereid', 'Dock'],
      ['at_man_o_war', 'Dock'],
    ],
    chinese: [],
    japanese: [['jp_umibozu', 'Dock']],
    aztec: [
      ['az_quinametzin', 'Great Temple'],
      ['az_axolotl', 'Dock'],
    ],
  };

  it('gives every god of a pantheon the pantheon-wide myth units, last', () => {
    for (const pantheon of PANTHEONS) {
      const units = pantheonWide[pantheon]!;
      for (const godId of godsOf(pantheon)) {
        const myth = resolveMythUnits(godId);
        // They close the list, in dataset order.
        expect(ids(myth.map((m) => m.unit)).slice(myth.length - units.length), godId).toEqual(
          units.map(([unitId]) => unitId),
        );
        for (const [unitId, building] of units) {
          const entry = myth.find((m) => m.unit.id === unitId)!;
          // The strip prints via[0].name, so it must read as the building.
          expect(entry.via, `${godId}: ${unitId}`).toEqual([
            { kind: 'building', name: building, scope: 'pantheon' },
          ]);
        }
      }
    }
  });

  it('keeps the Atlantean Servant with Oceanus, not the Dock', () => {
    // Oranos and Gaia can pick Oceanus; Kronos cannot.
    const servantOf = (godId: GodId) =>
      resolveMythUnits(godId).find((m) => m.unit.id === 'at_servant');
    expect(servantOf('oranos')!.via.map((v) => v.name)).toEqual(['Oceanus']);
    expect(servantOf('gaia')!.via.map((v) => v.name)).toEqual(['Oceanus']);
    expect(servantOf('kronos')).toBeUndefined();
  });

  it('gives Demeter alone the Harpy, between her minor-god and Dock units', () => {
    const myth = resolveMythUnits('demeter');
    expect(ids(myth.map((m) => m.unit))).toEqual([
      'gr_cyclops', // Ares (classical)
      'gr_lykaon', // Pan (classical)
      'gr_nemean_lion', // Aphrodite (heroic)
      'gr_hamadryad', // Hestia (heroic)
      'gr_medusa', // Hera (mythic)
      'gr_siren', // Persephone (mythic)
      'gr_harpy', // Temple, Demeter only
      'gr_scylla', // Dock, every Greek god
      'gr_carcinos', // Dock, every Greek god
    ]);
    const harpy = myth.find((m) => m.unit.id === 'gr_harpy')!;
    expect(harpy.via).toEqual([{ kind: 'building', name: 'Temple', scope: 'god' }]);
    expect(harpy.confidence).toBe('high');

    for (const godId of ['zeus', 'poseidon', 'hades']) {
      expect(ids(resolveMythUnits(godId).map((m) => m.unit))).not.toContain('gr_harpy');
    }
  });

  it('de-duplicates by unit id across minor-god, god and pantheon sources', () => {
    const data = cloneData();
    // Make the Scylla reachable three ways for Zeus: Dionysus (heroic, low
    // confidence), a Zeus-only building, and the pantheon-wide Dock.
    data.minorGods.dionysus!.mythUnits = ['gr_hydra', 'gr_scylla'];
    data.godMythUnits.zeus = [{ unit: 'gr_scylla', building: 'Temple', confidence: 'high' }];

    const myth = resolveMythUnits('zeus', data);
    const order = ids(myth.map((m) => m.unit));
    expect(order.filter((id) => id === 'gr_scylla')).toHaveLength(1);
    // It keeps its first (minor-god) position, right after the Hydra.
    expect(order.indexOf('gr_scylla')).toBe(order.indexOf('gr_hydra') + 1);

    const scylla = myth.find((m) => m.unit.id === 'gr_scylla')!;
    expect(scylla.via).toEqual([
      { kind: 'minorGod', name: 'Dionysus', id: 'dionysus', age: 'heroic' },
      { kind: 'building', name: 'Temple', scope: 'god' },
      { kind: 'building', name: 'Dock', scope: 'pantheon' },
    ]);
    expect(scylla.confidence).toBe('high');
  });

  it('carries the building entry\'s confidence when it is the only source', () => {
    const leviathan = resolveMythUnits('set').find((m) => m.unit.id === 'eg_leviathan')!;
    expect(leviathan.confidence).toBe('low');
  });
});

describe('per-opponent pins reorder threats (FR-21)', () => {
  it('moves pinned units to the front, in pin order', () => {
    const matchup = resolveMatchup('zeus', 'set', {
      pins: ['eg_axeman', 'eg_spearman', 'eg_war_elephant'],
    });
    const order = ids(matchup.threats.map((t) => t.unit));
    expect(order.slice(0, 3)).toEqual(['eg_axeman', 'eg_spearman', 'eg_war_elephant']);
    // The remaining threats keep their default priority order.
    expect(order.slice(3)).toEqual([
      'eg_chariot_archer',
      'eg_camel_rider',
      'eg_slinger',
      'eg_catapult',
      'eg_siege_tower',
    ]);
    // No threat is dropped or duplicated.
    expect(order).toHaveLength(8);
    expect(new Set(order).size).toBe(8);
  });

  it('ignores stale pin ids that are not threats for this matchup', () => {
    const matchup = resolveMatchup('zeus', 'set', {
      pins: ['gr_hoplite', 'eg_camel_rider'],
    });
    expect(matchup.threats[0]!.unit.id).toBe('eg_camel_rider');
    expect(matchup.threats).toHaveLength(8);
  });

  it('ignores a pin for an id that is not in the dataset at all', () => {
    // jp_yamabushi was removed in 1.1. An unknown id must be skipped, not throw.
    const matchup = resolveMatchup('zeus', 'amaterasu', {
      pins: ['jp_yamabushi', 'jp_yumi_archer'],
    });
    expect(matchup.threats[0]!.unit.id).toBe('jp_yumi_archer');
    expect(matchup.threats).toHaveLength(7);
  });

  it('leaves the default priority order when no pins are given', () => {
    expect(resolveMatchup('zeus', 'set').threats[0]!.unit.id).toBe('eg_spearman');
  });
});

describe('threatUnits — the customizer threat list', () => {
  it('lists an opponent\'s threats in default priority order', () => {
    expect(ids(threatUnits('set'))).toEqual([
      'eg_spearman',
      'eg_chariot_archer',
      'eg_camel_rider',
      'eg_axeman',
      'eg_slinger',
      'eg_war_elephant',
      'eg_catapult',
      'eg_siege_tower',
    ]);
  });

  it('includes the god-specific Fortress unit', () => {
    expect(ids(threatUnits('zeus'))).toContain('gr_myrmidon');
  });

  it('lists the Aztec threats with the Mythic-Age Jaguar Rider late', () => {
    expect(ids(threatUnits('huitzilopochtli'))).toEqual([
      'az_tlamanih_spearman',
      'az_tequihua_archer',
      'az_ocelotl_warrior',
      'az_coyote_warrior',
      'az_shorn_one',
      'az_eagle_warrior',
      'az_jaguar_rider',
      'az_otontin_smasher',
    ]);
  });
});

describe('mirror matchups — the same god or pantheon on both sides', () => {
  it('resolves a god against itself', () => {
    for (const godId of Object.keys(counterData.gods)) {
      const matchup = resolveMatchup(godId, godId);
      expect(matchup.player.id).toBe(godId);
      expect(matchup.opponent.id).toBe(godId);
      for (const threat of matchup.threats) {
        expect(threat.counter.units.length, `${godId} vs ${threat.unit.id}`).toBeGreaterThan(0);
      }
    }
  });

  it('does not answer a specialist with itself', () => {
    // 1.0 told a Greek player to build Hypaspists against Hypaspists.
    const counterOf = (godId: GodId, unitId: UnitId) =>
      resolveCounter(godId, unitId).units[0]!.id;
    expect(counterOf('zeus', 'gr_hypaspist')).toBe('gr_toxotes');
    expect(counterOf('zeus', 'gr_peltast')).toBe('gr_hippeus');
    expect(counterOf('zeus', 'gr_prodromos')).toBe('gr_hoplite');
    expect(counterOf('ra', 'eg_axeman')).toBe('eg_chariot_archer');
    expect(counterOf('ra', 'eg_slinger')).toBe('eg_camel_rider');
    expect(counterOf('ra', 'eg_camel_rider')).toBe('eg_spearman');
    expect(counterOf('odin', 'no_throwing_axeman')).toBe('no_raiding_cavalry');
    expect(counterOf('amaterasu', 'jp_samurai')).toBe('jp_yumi_archer');
    expect(counterOf('huitzilopochtli', 'az_shorn_one')).toBe('az_tequihua_archer');
  });
});

describe('edge cases', () => {
  it('appends god-specific Fortress threats and re-sorts by priority', () => {
    // Zeus adds the Myrmidon at priority 5, tying gr_prodromos. Stable sort
    // keeps the pantheon base unit (prodromos) ahead of the god-specific one.
    const threats = resolveThreats('set', 'zeus');
    expect(ids(threats.map((t) => t.unit))).toContain('gr_myrmidon');
    const order = ids(threats.map((t) => t.unit));
    expect(order.indexOf('gr_prodromos')).toBeLessThan(order.indexOf('gr_myrmidon'));
  });

  it('handles a major god with no Fortress extras (Set)', () => {
    expect(resolveThreats('zeus', 'set')).toHaveLength(8);
  });

  it('resolves the myth counter for every pantheon to a hero unit', () => {
    for (const godId of ['zeus', 'set', 'odin', 'kronos', 'fuxi', 'amaterasu', 'huitzilopochtli']) {
      const counter = resolveMythCounter(godId);
      expect(counter.units).toHaveLength(1);
      expect(counter.units[0]!.category).toBe('hero');
    }
  });

  it('throws a clear error on an unknown god id', () => {
    expect(() => resolveMatchup('zeus', 'ozymandias')).toThrow(/Unknown god id/);
  });

  it('throws a clear error on an unknown unit id', () => {
    expect(() => getUnit('jp_yamabushi')).toThrow(/Unknown unit id/);
  });
});
