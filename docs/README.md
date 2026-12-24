# Counter Companion - Data Files

Schema reference for the AoM Retold Counter Companion data layer. The data
files themselves live with the app source:

- `src/data/counter-data.json` - shipped, read-only. The curated counter dataset (schema v4).
- `src/data/user-settings.example.json` - template for the local read-write settings file.

The dataset reflects game build **19.18883** (released 2026-12-02) and was last
audited on 2026-12-24.

## Schema overview (v4)

Normalized. Catalogs are keyed by id; everything else references those ids.

| Section | Keyed by | Purpose |
|---------|----------|---------|
| `categories` | category id | The unit categories. |
| `counterRoles` | role id | Definitions of the values a unit's `counterRole` can take. Reference only. |
| `categoryCounters` | category id | Rock-paper-scissors core: which categories beat each category. Reference only. |
| `counterPlan` | enemy category | Recommendation engine: the ordered player roster roles to build against that category, plus a plain-language `note`. |
| `counterSpecialties` | counter role | What a specialised `counterRole` means on an enemy unit: the category it is built to kill (`strongAgainst`) and a caveat `note`. Only `counterInfantry`, `counterRanged` and `counterCavalry` have an entry. |
| `pantheons` | pantheon id | The 7 pantheons, each with a `roster` of role to unit id. |
| `gods` | god id | The 23 major gods. |
| `units` | unit id | All units: human, siege, hero, and myth. See "Unit fields" below. |
| `pantheonThreats` | pantheon id | Ordered base threat list shared by every god of that pantheon. |
| `godSpecificThreats` | god id | God-specific extras (Greek Fortress unique units). |
| `counterOverrides` | player god, then threat unit | Exceptions to the computed counter. Empty today. |
| `minorGods` | minor god id | The 69 minor gods: name, pantheon, age, `mythUnits`, `confidence`. |
| `godMinorChoices` | major god id | The 2 minor god choices each major god has at each Age. |
| `godMythUnits` | major god id | Myth units one major god trains at a building, whatever minor gods it picks. Each entry: `unit`, `building`, `confidence`. |
| `pantheonMythUnits` | pantheon id | Myth units every god of a pantheon trains at a building. Same entry shape. |

Fields beginning with `_` are documentation, ignored at runtime.

### Unit fields

| Field | Purpose |
|-------|---------|
| `name` | Display name. |
| `category` | One of the `categories`. Picks the `counterPlan` entry when the unit is the threat, and is what the specialty filter compares when the unit is the counter. |
| `counterRole` | What the unit is built to do. Read by the engine: on an enemy unit, a role listed in `counterSpecialties` gives the unit its specialty. |
| `pantheon` | The pantheon that fields it. |
| `image` | Always `images/units/<id>.png`. |
| `isMyth` | True for myth units. |
| `uniqueTo` | Optional. The one major god that gets this Fortress unit. |
| `counterPlan` | Optional. A per-unit `{ roles, note }` that replaces `counterPlan[category]` when this unit is the threat. Used once, for the Throwing Axeman. |

Unit ids are permanent: saved user pins are keyed by them. Rename a unit by
changing `name` only (the Norse `no_ulfsark` is the Retold "Berserk").

## Runtime resolution

For a selected (player god, opponent god) pair:

1. **Enemy threats** = `pantheonThreats[opponentGod.pantheon]` + `godSpecificThreats[opponentGod]`, ordered by `priority`.
2. **Enemy possible myth units**, de-duplicated by unit id and each displayed as "possible":
   1. `minorGods[m].mythUnits` for every `m` in `godMinorChoices[opponentGod]`, in classical, heroic, mythic order;
   2. then `godMythUnits[opponentGod]`;
   3. then `pantheonMythUnits[opponentGod.pantheon]`.

   Each unit records where it comes from: the minor god, or the building (shown as "via Dock").
3. **Counter** for each threat unit:
   1. Take the threat unit's own `counterPlan` if it has one, otherwise `counterPlan[threat.category]`.
   2. Read the threat's specialty: `counterSpecialties[threat.counterRole].strongAgainst`. `counterInfantry` means it is built to kill infantry, `counterRanged` ranged soldiers, `counterCavalry` cavalry. Any other `counterRole` means no specialty.
   3. Walk the plan's roles in order and resolve each through `pantheons[playerGod.pantheon].roster`. Skip a role when the pantheon has no unit for it, when its unit is already in the list, or when its unit's `category` equals the threat's specialty.
   4. If that leaves nothing, walk the roles again without the specialty rule, so there is always an answer.

   The first unit in the result is the one the strip shows. The tip is the plan's `note`, followed by the specialty's `note` when the specialty rule was applied.
4. **Override**: `counterOverrides[playerGod][threatUnit]`, when present, replaces step 3 entirely.
5. The enemy **myth group** always resolves to the player's `hero` (`counterPlan.myth`).

The rule in step 3 exists so the app never tells the player to build the very
unit type the enemy unit is built to kill (Hypaspist against Hypaspist, Peltast
against Slinger). `npm run prove` prints the spot checks and sweeps every
pantheon pair for such recommendations; the test suite asserts there are none.

### The counter plan

| Enemy category | Roster roles, in order |
|----------------|------------------------|
| infantry | counterInfantry, ranged, infantry, cavalry |
| ranged | counterRanged, cavalry, infantry |
| cavalry | counterCavalry, infantry, ranged |
| siege | cavalry, counterInfantry, infantry |
| myth | hero |
| hero | infantry, ranged, cavalry |
| building | siege |

Per-unit exception: the **Throwing Axeman** is answered with `cavalry`, then
`ranged`. Update 19.14612 raised its pierce armor (15% to 25%) and cut its hack
armor (30% to 20%); the developer note says the change helps it survive ranged
units and weakens it against cavalry and fast infantry.

### Roster notes

- **Norse** have no `ranged` role. The Throwing Axeman (`counterInfantry`) is a ranged infantry unit.
- **Egyptian** and **Japanese** have no general `infantry` role.
- **Atlantean** `counterInfantry` is the Cheiroballista (5x vs infantry). The `siege` role is the Destroyer, an anti-building infantry unit (9x vs buildings, no bonus vs infantry).
- **Chinese** `counterInfantry` is the Fire Archer (3x vs infantry), which also fills `ranged`. The Chu Ko Nu has had no infantry bonus since update 18.21333.
- **Japanese** `counterInfantry` is the Samurai, only a soft anti-infantry unit (1.5x).
- **Aztec** `siege` is the Otontin Smasher, an anti-building infantry unit. The Jaguar Rider (`cavalry`) is a Mythic Age unit, Heroic for Tezcatlipoca since update 19.12998, so it sits late in the Aztec threat order.

## Research status

Audited for version 1.1 against the official patch notes and pantheon pages on
ageofempires.com and against the Fandom wiki. No patch after 19.10195 added or
removed a god or a playable unit, or changed a roster role.

**Confirmed (`confidence: "high"`):**
- All 23 major gods, the 7 pantheon rosters and threat lists, and the counter system.
- All 69 minor gods, their pantheon and Age, and the major-god minor-god availability matrix.
- Greek Fortress unique units: Myrmidon (Zeus), Hetairos (Poseidon), Gastraphetoros (Hades), Amazon Archer (Demeter, added update 19.5934).
- Every minor-god myth unit attribution that an official patch note or pantheon page names, or that the audit confirmed.
- Demeter's Harpy (Temple).

**Lower confidence (`confidence: "low"`), resting on the wiki alone:**
- The minor gods Hephaestus, Dionysus, Nephthys, Njord, Hyperion, Coyolxauhqui and Tlaloc.
- Every `pantheonMythUnits` entry. Naval (Dock) myth units are not tied to minor gods in Retold; official notes label them by Age only. The Atlantean Servant is the exception and stays with Oceanus.
- These do not affect counter advice (all myth units resolve to the player's hero); they affect only which myth unit names and pictures are shown. Re-verify after future patches.

**Notes:**
- Only the Greek pantheon ties unique Fortress units to major gods. Other pantheons share their Fortress-equivalent roster; major gods there differ via bonuses, god powers, and exclusive minor gods.
- Rushou (Chinese) also grants the Pixiu, a trade/economy myth unit that does not fight. It is deliberately not listed as a possible enemy myth unit.
- The Chinese pantheon has no `pantheonMythUnits` entries today.
- `jp_daimyo` and `jp_bushi` are in the unit catalog but no roster, threat list or myth list references them, so the app never shows them.

## Known omissions

Deliberately not in the dataset for this release:

- Extra heroes: Priest, Godi, Miko, Onmyōji, Pioneer, Jiang Ziya, the god-unique Chinese heroes, Teixiptla.
- Fire Siphon, War Turtle, Chiwen, Xuanwu, Mutant Axolotl, Kitsune, Honengyo.
- Mercenaries and scouts.

## Images

Every unit points at `images/units/<id>.png` and every god at
`images/gods/<id>.png`, under `public/`. A unit with no file yet shows the
app's placeholder. The units still waiting for a screenshot are listed in
`public/images/README.md`.

## Guards

`src/data/counter-data.test.ts` checks the real dataset on every test run:
every referenced unit, god, minor-god and pantheon id exists; every
`counterRole`, category and roster role is a known value; every image path has
the form above; every image file exists, except an explicit allowlist of units
still waiting for a screenshot; and no unit or god image on disk is
unreferenced. `src/data/resolve.test.ts` holds the counter-logic tests,
including the approved spot-check table.

## Updating for balance patches

Edit `counter-data.json`, bump `gamePatch` and `lastUpdated`, and run
`npm test` and `npm run prove`. The counter model is role- and category-based,
so most patches change unit stats rather than counter roles. When a patch does
change what a unit is good against, update its `counterRole` (and the roster
slot it fills); when a single unit needs a different answer than its category,
give it a `counterPlan`. Re-verify any `confidence: "low"` entries when new
sources appear.
