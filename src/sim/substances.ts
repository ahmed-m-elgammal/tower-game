/**
 * Substances flowing through the network (GDD §7.1).
 *
 * The GDD names three families:
 *   - raw **Water** from Spring tiles (infinite),
 *   - raw **Pigments** — Soot from groves, plus vein minerals,
 *   - **Drops of ink** — the common unit; the only thing glyphs, Vats and
 *     cards accept ("Black = Water + Soot").
 *
 * Raw water and Black ink both read as the Water hue, so they are distinct
 * substances: Vats absorb ink only and pass raw water through ("take what
 * they want; the rest passes", GDD §7.2), while Grinders pair raw water with
 * a pigment. Pigment→hue pairing follows the palette (GDD §6/§16.1):
 *   Soot→Water(black) · Cinnabar→Fire · Malachite→Wood · Ochre→Earth ·
 *   Gofun→Metal.
 */

export const Substance = {
  Water: 0,
  InkWater: 1,
  InkWood: 2,
  InkFire: 3,
  InkEarth: 4,
  InkMetal: 5,
  PigSoot: 6,
  PigCinnabar: 7,
  PigMalachite: 8,
  PigOchre: 9,
  PigGofun: 10,
} as const;
export type Substance = (typeof Substance)[keyof typeof Substance];

/** Ink substances are 1..5; display hue index = substance - 1. */
export function isInk(s: number): boolean {
  return s >= 1 && s <= 5;
}

/** Pigments are 6..10. */
export function isPigment(s: number): boolean {
  return s >= 6 && s <= 10;
}

/** Ink hue (ElementHue index 0..4) that an ink substance displays as. */
export function inkHue(s: number): number {
  return s - 1;
}

/** Ink substance produced by grinding a pigment drop with water.
 *  The pigment enum order (Soot, Cinnabar, Malachite, Ochre, Gofun) does not
 *  follow the ink order (Water, Wood, Fire, Earth, Metal): Cinnabar is the
 *  Fire hue and Malachite the Wood hue (palette, GDD §6/§16.1). */
const PIGMENT_TO_INK: Readonly<Record<number, number>> = {
  [Substance.PigSoot]: Substance.InkWater, // Soot burns to Black
  [Substance.PigCinnabar]: Substance.InkFire, // vermilion
  [Substance.PigMalachite]: Substance.InkWood, // green
  [Substance.PigOchre]: Substance.InkEarth, // ochre yellow
  [Substance.PigGofun]: Substance.InkMetal, // shell white
};

export function inkOfPigment(p: number): number {
  const ink = PIGMENT_TO_INK[p];
  if (ink === undefined) throw new Error(`inkOfPigment: not a pigment ${p}`);
  return ink;
}

/** Pigment substance that produces the given ink hue (ElementHue index). */
export function pigmentOfHue(hue: number): number {
  switch (hue) {
    case 0:
      return Substance.PigSoot;
    case 1:
      return Substance.PigMalachite;
    case 2:
      return Substance.PigCinnabar;
    case 3:
      return Substance.PigOchre;
    case 4:
      return Substance.PigGofun;
    default:
      throw new Error(`pigmentOfHue: bad hue ${hue}`);
  }
}

export const SUBSTANCE_NAMES: ReadonlyArray<string> = [
  'Water',
  'Black',
  'Wood ink',
  'Fire ink',
  'Earth ink',
  'Metal ink',
  'Soot',
  'Cinnabar',
  'Malachite',
  'Ochre',
  'Gofun',
];
