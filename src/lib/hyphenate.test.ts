import { describe, expect, it } from 'vitest';
import { counterData } from '../data/counterData';
import {
  MYTH_NAME_BOX,
  MYTH_VIA_FIT_EM,
  SOFT_HYPHEN,
  UNIT_NAME_BOX,
  estimateWidthEm,
  fitName,
  softHyphenate,
  wrappedLines,
} from './hyphenate';
import type { NameBox } from './hyphenate';

/** Show soft hyphens as a visible dot, to keep the expectations readable. */
const dots = (text: string) => text.replaceAll(SOFT_HYPHEN, '·');

// Room for a name, in em of its font size: the strip's own boxes.
const UNIT_COLUMN = UNIT_NAME_BOX.widthPx / UNIT_NAME_BOX.fontPx;
const MYTH_COLUMN = MYTH_NAME_BOX.widthPx / MYTH_NAME_BOX.fontPx;
const VIA_LINE = MYTH_VIA_FIT_EM;

describe('softHyphenate', () => {
  it('leaves a word that fits its column alone', () => {
    for (const name of ['Hoplite', 'Toxotes', 'Hypaspist', 'Petrobolos', 'Helepolis']) {
      expect(softHyphenate(name, UNIT_COLUMN)).toBe(name);
    }
  });

  it('errs towards hyphenating a word that only just fits', () => {
    // 60.2px in a 65px column: it fits, so the browser will not use the soft
    // hyphens — but it is within the safety margin, so they are there.
    expect(dots(softHyphenate('Prodromos', UNIT_COLUMN))).toBe('Pro·dro·mos');
    expect(wrappedLines('Prodromos', UNIT_COLUMN)).toBe(1);
  });

  it('leaves multi-word names to break at their spaces', () => {
    for (const name of ['War Elephant', 'Throwing Axeman', 'Raiding Cavalry', 'Mountain Giant']) {
      expect(softHyphenate(name, UNIT_COLUMN)).toBe(name);
    }
    expect(softHyphenate('Obsidian Butterfly', MYTH_COLUMN)).toBe('Obsidian Butterfly');
  });

  it('breaks a word that is too wide at syllables', () => {
    expect(dots(softHyphenate('Cheiroballista', UNIT_COLUMN))).toBe('Chei·ro·bal·lista');
    expect(dots(softHyphenate('Hippocampus', UNIT_COLUMN))).toBe('Hip·po·cam·pus');
    expect(dots(softHyphenate('Stymphalian Bird', MYTH_COLUMN))).toBe('Stym·pha·lian Bird');
    expect(dots(softHyphenate('Takemikazuchi', VIA_LINE))).toBe('Take·mi·ka·zu·chi');
    expect(dots(softHyphenate('Mictlantecuhtli', VIA_LINE))).toBe('Mic·tlan·te·cuh·tli');
  });

  it('uses the hand-placed break where one is given', () => {
    // The approved mockup breaks this one as "Gastra-phetoros".
    expect(dots(softHyphenate('Gastraphetoros', UNIT_COLUMN))).toBe('Gastra·phetoros');
  });

  it('keeps the original capitalisation and diacritics', () => {
    expect(dots(softHyphenate('GASTRAPHETOROS', UNIT_COLUMN))).toBe('GASTRA·PHETOROS');
    expect(dots(softHyphenate('Huehuecóyotl', VIA_LINE))).toBe('Hue·hue·cóyotl');
  });

  it('depends on the room available, not on the word alone', () => {
    expect(softHyphenate('Hephaestus', VIA_LINE)).toBe('Hephaestus');
    expect(dots(softHyphenate('Hephaestus', 4))).toBe('Hephaes·tus');
    expect(softHyphenate('Gastraphetoros', 20)).toBe('Gastraphetoros');
  });

  it('never strands fewer than three letters at either end of a word', () => {
    for (const name of ['Atlantean', 'Petsuchos', 'Manticore', 'Tzitzimitl', 'Ōkuninushi']) {
      const parts = softHyphenate(name, 1).split(SOFT_HYPHEN);
      expect(parts.length, name).toBeGreaterThan(1);
      for (const part of [parts[0]!, parts[parts.length - 1]!]) {
        expect([...part].length, `${name}: "${part}"`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('leaves spaces, hyphens and punctuation untouched', () => {
    expect(softHyphenate('Ame-no-Uzume', VIA_LINE)).toBe('Ame-no-Uzume');
    expect(softHyphenate("Man O' War", UNIT_COLUMN)).toBe("Man O' War");
    expect(softHyphenate('', UNIT_COLUMN)).toBe('');
  });
});

describe('estimateWidthEm', () => {
  it('is close to the measured width of real names', () => {
    // Measured in the webview at 12px semibold: 60.2px and 83.5px.
    expect(estimateWidthEm('Prodromos') * 12).toBeCloseTo(60.2, 0);
    expect(estimateWidthEm('Gastraphetoros') * 12).toBeCloseTo(83.5, 0);
  });
});

describe('wrappedLines', () => {
  it('counts one line for a name that fits', () => {
    expect(wrappedLines('Hoplite', UNIT_COLUMN)).toBe(1);
    expect(wrappedLines('Petrobolos', UNIT_COLUMN)).toBe(1);
    expect(wrappedLines('', UNIT_COLUMN)).toBe(0);
  });

  it('breaks at spaces', () => {
    expect(wrappedLines('Raiding Cavalry', UNIT_COLUMN)).toBe(2);
    expect(wrappedLines('Throwing Axeman', UNIT_COLUMN)).toBe(2);
    // Two short words share a line.
    expect(wrappedLines('War Elephant', 20)).toBe(1);
  });

  it('breaks a word that is too wide at its soft hyphens', () => {
    expect(wrappedLines('Gastraphetoros', UNIT_COLUMN)).toBe(2);
    expect(wrappedLines('Cheiroballista', UNIT_COLUMN)).toBe(2);
  });

  it('counts a third line when two words cannot share one', () => {
    // "White Horse" measures 67.7px at 12px semibold: 2.7px too wide for 65px.
    expect(wrappedLines('White Horse Cavalry', UNIT_COLUMN)).toBe(3);
    expect(wrappedLines('White Horse Cavalry', UNIT_NAME_BOX.widthPx / UNIT_NAME_BOX.tightFontPx)).toBe(2);
  });
});

describe('fitName', () => {
  it('keeps the normal size for a name that takes two lines or fewer', () => {
    expect(fitName('Hoplite', UNIT_NAME_BOX)).toEqual({ text: 'Hoplite', tight: false });
    expect(fitName('Raiding Cavalry', UNIT_NAME_BOX).tight).toBe(false);
    expect(dots(fitName('Gastraphetoros', UNIT_NAME_BOX).text)).toBe('Gastra·phetoros');
  });

  it('sets a name that would take three lines in the tight size', () => {
    expect(fitName('White Horse Cavalry', UNIT_NAME_BOX)).toEqual({
      text: 'White Horse Cavalry',
      tight: true,
    });
  });
});

/**
 * Whatever names the dataset holds — today's or ones added later — every piece
 * left after hyphenation must fit its line, or the browser falls back to
 * breaking mid-word with no hyphen. A failure here means a new name needs an
 * entry in BREAKS (or the syllable rule needs another consonant cluster).
 */
describe('every name in the dataset can be laid out without a forced break', () => {
  const HYPHEN = estimateWidthEm('-') / 2; // a hyphen is narrow; the table default is generous

  function widestPiece(name: string, fitEm: number): { piece: string; em: number } {
    let worst = { piece: '', em: 0 };
    // Line-break opportunities: spaces and real hyphens (the hyphen stays on
    // the line it ends), and soft hyphens (which add a hyphen when used).
    for (const word of softHyphenate(name, fitEm).split(/\s+|(?<=-)/)) {
      const parts = word.split(SOFT_HYPHEN);
      parts.forEach((part, index) => {
        const em = estimateWidthEm(part) + (index < parts.length - 1 ? HYPHEN : 0);
        if (em > worst.em) worst = { piece: part, em };
      });
    }
    return worst;
  }

  const entries = <T,>(record: Record<string, T>): T[] =>
    Object.entries(record)
      .filter(([id]) => !id.startsWith('_'))
      .map(([, value]) => value);

  it('unit names fit a strip column', () => {
    for (const unit of entries(counterData.units)) {
      const fitEm = unit.isMyth ? MYTH_COLUMN : UNIT_COLUMN;
      const { piece, em } = widestPiece(unit.name, fitEm);
      expect(em, `"${piece}" in "${unit.name}"`).toBeLessThanOrEqual(fitEm);
    }
  });

  // A strip row has the height for a two-line name. A failure here means a
  // new name is too long even for the tight size: shorten it in the UI layer
  // or give the row more room.
  it('unit names take two lines at most, at the normal or the tight size', () => {
    const linesIn = (name: string, box: NameBox) => {
      const fitted = fitName(name, box);
      const fontPx = fitted.tight ? box.tightFontPx : box.fontPx;
      return wrappedLines(name, box.widthPx / fontPx);
    };
    for (const unit of entries(counterData.units)) {
      const box = unit.isMyth ? MYTH_NAME_BOX : UNIT_NAME_BOX;
      expect(linesIn(unit.name, box), unit.name).toBeLessThanOrEqual(box.maxLines);
    }
  });

  it('minor god names fit a "via" line', () => {
    for (const minorGod of entries(counterData.minorGods)) {
      const { piece, em } = widestPiece(minorGod.name, VIA_LINE);
      expect(em, `"${piece}" in "${minorGod.name}"`).toBeLessThanOrEqual(VIA_LINE);
    }
  });
});
