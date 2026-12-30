/**
 * Deterministic per-student question and option shuffling helpers.
 * Canonical answer letters ('A' | 'B' | 'C' | 'D') are ALWAYS preserved in the database
 * so historical scoring, ExamService, and result views remain 100% compatible.
 */

export type OptionLetter = 'A' | 'B' | 'C' | 'D';
export const OPTION_LETTERS: OptionLetter[] = ['A', 'B', 'C', 'D'];

export function getStringSeed(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return h;
}

export function createSeededRandom(seed: number): () => number {
  let s = seed;
  return function () {
    s |= 0;
    s = (s + 0x9e3779b9) | 0;
    let t = s ^ (s >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t = t ^ (t >>> 15);
    t = Math.imul(t, 0x735a2d97);
    return ((t = t ^ (t >>> 15)) >>> 0) / 4294967296;
  };
}

const POSITIONAL_OPTION_REGEX =
  /\b(all\s+of\s+(?:the\s+)?above|none\s+of\s+(?:the\s+)?(?:above|these)|both\s*\(?[a-d1-4]\)?\s*(?:and|&|,)\s*\(?[a-d1-4]\)?|only\s*\(?[a-d]\)?\s*and\s*\(?[a-d]\)?|\(?[a-d]\)?\s+is\s+correct|table\s+[a-d]|graph\s+[a-d]|figure\s+[a-d]|statement\s+[a-d])\b/i;

/**
 * Returns false if shuffling a question's 4 options would break positional references
 * like "Both (A) and (B)", "All of the above", "None of these", or "Table A".
 */
export function shouldShuffleQuestionOptions(options: string[]): boolean {
  if (!Array.isArray(options) || options.length !== 4) return false;
  for (const opt of options) {
    if (!opt) return false;
    if (POSITIONAL_OPTION_REGEX.test(opt)) return false;
  }
  return true;
}

/**
 * Returns a deterministic permutation array of indices [0, 1, 2, 3].
 * `perm[displayedIndex] = canonicalIndex`
 * Example: perm = [2, 0, 3, 1] means displayed option A shows canonical option C.
 */
export function getOptionPermutation(
  studentCpId: string,
  examId: string,
  questionId: string,
  options: string[]
): number[] {
  if (!shouldShuffleQuestionOptions(options)) {
    return [0, 1, 2, 3];
  }
  const seed = getStringSeed(`${studentCpId}_${examId}_${questionId}_opts`);
  const rand = createSeededRandom(seed);
  const perm = [0, 1, 2, 3];
  for (let i = perm.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = perm[i];
    perm[i] = perm[j];
    perm[j] = tmp;
  }
  return perm;
}

export function applyOptionPermutation<T>(options: T[], perm: number[]): T[] {
  if (options.length !== 4 || perm.length !== 4) return options;
  return [options[perm[0]], options[perm[1]], options[perm[2]], options[perm[3]]];
}

export function mapDisplayedToCanonical(displayedLetter: OptionLetter, perm: number[]): OptionLetter {
  const dispIdx = OPTION_LETTERS.indexOf(displayedLetter);
  if (dispIdx < 0 || perm.length !== 4) return displayedLetter;
  const canonicalIdx = perm[dispIdx];
  return OPTION_LETTERS[canonicalIdx] ?? displayedLetter;
}

export function mapCanonicalToDisplayed(canonicalLetter: OptionLetter, perm: number[]): OptionLetter {
  const canonicalIdx = OPTION_LETTERS.indexOf(canonicalLetter);
  if (canonicalIdx < 0 || perm.length !== 4) return canonicalLetter;
  const dispIdx = perm.indexOf(canonicalIdx);
  return OPTION_LETTERS[dispIdx >= 0 ? dispIdx : canonicalIdx] ?? canonicalLetter;
}
