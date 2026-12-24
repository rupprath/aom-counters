# Bundled images

Unit and god artwork for the app. Files here are bundled into the app and
served at the root path the dataset already references.

```
public/images/units/{id}.png   e.g. public/images/units/gr_hoplite.png
public/images/gods/{id}.png    e.g. public/images/gods/zeus.png
```

The `{id}` keys match `src/data/counter-data.json` (`units` and `gods`). Until
a file exists, the app renders a neutral silhouette in the slot — drop the PNG
in and it appears, no code change needed.

The file name is always the id, even when the display name differs: the Norse
Berserk is `no_ulfsark.png` (its pre-Retold name), because saved user pins are
keyed by the id.

## Units still needing a screenshot

These 12 myth units were added to the dataset in version 1.1 and show the
silhouette until their PNG is added:

| File | Unit | Pantheon |
|------|------|----------|
| `gr_harpy.png` | Harpy | Greek (Demeter) |
| `no_troll.png` | Troll | Norse |
| `no_fenris_wolf_brood.png` | Fenris Wolf Brood | Norse |
| `at_centimanus.png` | Centimanus | Atlantean |
| `jp_jorogumo.png` | Jorogumo | Japanese |
| `jp_raiju.png` | Raiju | Japanese |
| `jp_asura.png` | Asura | Japanese |
| `jp_onmoraki.png` | Onmoraki | Japanese |
| `az_maquizcoatl.png` | Maquizcoatl | Aztec |
| `az_chaneque.png` | Chaneque | Aztec |
| `az_ayotochtli.png` | Ayotochtli | Aztec |
| `az_tunkuluchu.png` | Tunkuluchu | Aztec |

The picture appears as soon as the file is there. Then remove the unit's id
from the `AWAITING_SCREENSHOT` list in `src/data/counter-data.test.ts` (the
data test fails until you do, so the list cannot go stale) and from this table.

Not needed: `jp_daimyo.png` and `jp_bushi.png`. Those two units are in the
dataset but the app never displays them.

The data test (`npm test`) fails if a unit other than the ones above has no
image, if a unit's image path is not `images/units/{id}.png`, or if this
folder holds a unit or god PNG the dataset does not reference. A leftover file
for a removed unit (such as `jp_yamabushi.png`, deleted in 1.1) must go.

## Dimensions

Author every image as a **128×128 px square PNG** — units and gods alike.

The largest on-screen slot is the strip's 44×44 CSS-px unit tile; god
portraits top out at 40×40. At 200% Windows display scaling that 44 px slot is
88 device pixels, so 128×128 gives crisp rendering with headroom and
downscales cleanly to every smaller slot (36, 32, 22, 16 px). Files stay small
(a cropped screenshot PNG is a few KB up to ~30 KB).

Slots are square and rendered with `object-fit: cover`, which center-crops a
non-square source. So: crop **square**, and frame each unit/god **centered and
consistently** so it reads at small sizes.

## Sourcing (GCUR compliance)

Images must be **cropped screenshots** from Age of Mythology: Retold, used
under Microsoft's Game Content Usage Rules. Do **not** extract or
reverse-engineer game asset files — screenshots only. See requirements
section 9.1 and the app's About screen.
