/**
 * Soft hyphenation for names shown in narrow columns.
 *
 * A strip column is 72px wide, so a long single-word name — "Gastraphetoros",
 * "Cheiroballista" — has to break somewhere. Left to itself the browser breaks
 * wherever the line happens to run out ("Gastraphe/toros", no hyphen). This
 * inserts soft hyphens (U+00AD) at syllable boundaries instead, which the
 * browser renders as a proper hyphenated break.
 *
 * Only words too wide to fit the column on their own are touched. A word that
 * fits is left whole, so a two-word name still breaks at its space ("War /
 * Elephant") rather than at a syllable the browser happened to reach first
 * ("War Ele-/phant").
 *
 * It is a display concern only — the dataset keeps plain names — and it works
 * on the letters of whatever name it is given rather than on a list of known
 * units, so names that are added or renamed are covered without touching this
 * file. `BREAKS` is only for words where the general rule reads badly.
 */

export const SOFT_HYPHEN = '\u00AD';

/** Never strand fewer than this many letters on either side of a break. */
const MIN_PART_LENGTH = 3;

/**
 * A word is hyphenated once its estimated width passes this share of the
 * space. The estimate ignores kerning and the installed font may run a little
 * wider than the one measured, so it errs towards hyphenating: a spare soft
 * hyphen is invisible, a missing one is an ugly break.
 */
const FIT_MARGIN = 0.92;

/** Hand-placed breaks, keyed by the lowercase word; `-` marks each one. */
const BREAKS: Record<string, string> = {
  gastraphetoros: 'gastra-phetoros',
  huitzilopochtli: 'huitzilo-pochtli',
};

/** Consonant pairs that start a syllable together and are never split. */
const CLUSTERS = new Set([
  'ch', 'ph', 'th', 'sh', 'kh', 'gh', 'rh',
  'tl', 'tz', 'ts',
  'tr', 'dr', 'br', 'cr', 'gr', 'pr', 'fr', 'kr',
  'pl', 'bl', 'cl', 'gl', 'fl', 'kl',
]);

/**
 * Advance width of each letter in Segoe UI Semibold, in hundredths of an em,
 * measured in the webview. Regular weight runs about 3% narrower, so using
 * these for both keeps the estimate on the safe side.
 */
const LETTER_WIDTHS: Record<string, number> = {
  a: 52, b: 60, c: 47, d: 60, e: 53, f: 34, g: 60, h: 58, i: 26, j: 28, k: 52, l: 26, m: 89,
  n: 58, o: 60, p: 60, q: 60, r: 37, s: 43, t: 36, u: 58, v: 51, w: 76, x: 50, y: 51, z: 46,
  A: 67, B: 60, C: 59, D: 72, E: 52, F: 50, G: 70, H: 74, I: 29, J: 37, K: 61, L: 49, M: 92,
  N: 77, O: 76, P: 58, Q: 76, R: 62, S: 54, T: 57, U: 70, V: 64, W: 97, X: 62, Y: 58, Z: 59,
};
/** For anything not in the table. */
const DEFAULT_LETTER_WIDTH = 60;

/** A letter without its diacritic: ō -> o, é -> e, ü -> u. */
function baseLetter(letter: string): string {
  return letter.normalize('NFD').charAt(0);
}

function isVowel(letter: string): boolean {
  return 'aeiouy'.includes(baseLetter(letter).toLowerCase());
}

/** Estimated width of a word, in em of its own font size. */
export function estimateWidthEm(word: string): number {
  let hundredths = 0;
  for (const letter of word) {
    hundredths += LETTER_WIDTHS[baseLetter(letter)] ?? DEFAULT_LETTER_WIDTH;
  }
  return hundredths / 100;
}

/**
 * Indexes (into the word's letters) before which the word may break: at the
 * consonant — or consonant cluster — that opens each syllable after the first.
 * "Cheiroballista" -> Chei·ro·bal·lista.
 */
function syllableBreaks(letters: string[]): number[] {
  const breaks: number[] = [];
  let seenVowel = false;
  for (let i = 0; i < letters.length; i++) {
    const vowel = isVowel(letters[i]!);
    if (vowel && seenVowel && i > 0 && !isVowel(letters[i - 1]!)) {
      let start = i - 1;
      if (
        i >= 2 &&
        !isVowel(letters[i - 2]!) &&
        CLUSTERS.has((letters[i - 2]! + letters[i - 1]!).toLowerCase())
      ) {
        start = i - 2;
      }
      if (start >= MIN_PART_LENGTH && letters.length - start >= MIN_PART_LENGTH) {
        breaks.push(start);
      }
    }
    if (vowel) seenVowel = true;
  }
  return breaks;
}

/** The break indexes a `BREAKS` pattern spells out, or null if it is not this word. */
function patternBreaks(pattern: string, word: string): number[] | null {
  if (pattern.replaceAll('-', '') !== word.toLowerCase()) return null;
  const breaks: number[] = [];
  let index = 0;
  for (const char of pattern) {
    if (char === '-') breaks.push(index);
    else index++;
  }
  return breaks;
}

function hyphenateWord(word: string, fitEm: number): string {
  if (estimateWidthEm(word) <= fitEm * FIT_MARGIN) return word;
  const letters = [...word];
  const pattern = BREAKS[word.toLowerCase()];
  const breaks = (pattern && patternBreaks(pattern, word)) || syllableBreaks(letters);
  if (breaks.length === 0) return word;
  const at = new Set(breaks);
  return letters.map((letter, i) => (at.has(i) ? SOFT_HYPHEN + letter : letter)).join('');
}

/**
 * Add soft hyphens to the words of `name` that are too wide for a space
 * `fitEm` wide — the available width divided by the font size, so 66px of room
 * for 12px text is 5.5. Spaces, existing hyphens and punctuation are untouched,
 * and so is every word that fits.
 */
export function softHyphenate(name: string, fitEm: number): string {
  return name.replace(/\p{L}+/gu, (word) => hyphenateWord(word, fitEm));
}

/* ---- How many lines a name takes ----------------------------------------- */

/** Width of a space, and of the hyphen shown at a break, in em. */
const SPACE_EM = 0.28;
const HYPHEN_EM = 0.4;
/** Lines are counted against a little less than the full room, to be safe. */
const LINE_MARGIN = 0.97;

/**
 * The number of lines `name` takes in a space `fitEm` wide, breaking where the
 * browser will: at spaces, after hyphens, and at the soft hyphens that
 * `softHyphenate` adds. An estimate, erring towards more lines.
 */
export function wrappedLines(name: string, fitEm: number): number {
  const room = fitEm * LINE_MARGIN;
  let lines = 0;
  let used = 0; // em used on the current line; 0 = the line is empty

  for (const word of softHyphenate(name, fitEm).split(/\s+/)) {
    if (word === '') continue;
    // The pieces a word can be split into, and whether each ends in a hyphen
    // of its own (so none is added when the line breaks after it).
    const pieces = word.split(new RegExp(`${SOFT_HYPHEN}|(?<=-)`));
    const widthOf = (from: number, to: number): number => {
      let em = 0;
      for (let k = from; k < to; k++) {
        const piece = pieces[k]!;
        em += piece.endsWith('-')
          ? estimateWidthEm(piece.slice(0, -1)) + HYPHEN_EM
          : estimateWidthEm(piece);
      }
      // Broken after a piece with no hyphen of its own: one is drawn.
      if (to < pieces.length && !pieces[to - 1]!.endsWith('-')) em += HYPHEN_EM;
      return em;
    };

    let next = 0;
    while (next < pieces.length) {
      if (lines === 0) lines = 1;
      const lead = used > 0 && next === 0 ? SPACE_EM : 0;
      // The longest run of pieces that still fits on this line.
      let end = pieces.length;
      while (end > next && used + lead + widthOf(next, end) > room) end--;
      if (end === next) {
        if (used > 0) {
          // Nothing more fits here: carry on from a new line.
          lines++;
          used = 0;
          continue;
        }
        // One piece wider than a whole line; it takes the line regardless.
        end = next + 1;
      }
      used += lead + widthOf(next, end);
      next = end;
      if (next < pieces.length) {
        lines++;
        used = 0;
      }
    }
  }
  return lines;
}

/* ---- Names in the strip's columns ---------------------------------------- */

/**
 * The room a name has: the width of its column, the font size it is normally
 * set in, and a slightly smaller size used when the normal one would take more
 * than `maxLines` lines (the row has no height for a third line).
 */
export interface NameBox {
  widthPx: number;
  fontPx: number;
  tightFontPx: number;
  maxLines: number;
}

/**
 * The boxes of the strip, mirroring app.css: a unit column is 72px with 3px of
 * padding each side and a 1px rule; a myth column is 68px likewise. `.name` is
 * 12px (11px when `.tight`); in a myth column 11.5px (10.5px when tight).
 */
export const UNIT_NAME_BOX: NameBox = { widthPx: 65, fontPx: 12, tightFontPx: 11, maxLines: 2 };
export const MYTH_NAME_BOX: NameBox = { widthPx: 61, fontPx: 11.5, tightFontPx: 10.5, maxLines: 2 };
/** The "via …" line under a myth unit: the same column, at 10.5px. */
export const MYTH_VIA_FIT_EM = 61 / 10.5;

/**
 * `name` ready to draw in `box`: soft-hyphenated for the font size it will be
 * set in, and whether that is the tight size.
 */
export function fitName(name: string, box: NameBox): { text: string; tight: boolean } {
  const fitEm = box.widthPx / box.fontPx;
  if (wrappedLines(name, fitEm) <= box.maxLines) {
    return { text: softHyphenate(name, fitEm), tight: false };
  }
  return { text: softHyphenate(name, box.widthPx / box.tightFontPx), tight: true };
}
