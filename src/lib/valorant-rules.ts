/**
 * Official VALORANT / VCT Tournament Match Rules:
 * - Regulation (Rounds 1–24):
 *   - First 12 rounds (R1–R12): Team A & Team B on starting sides (parity 0).
 *   - Halftime swap after Round 12 (R13–R24): sides swap automatically (parity 1).
 *   - First team to 13 rounds wins immediately while opponent has < 12.
 * - Overtime (Triggered at 12–12, Round 25+):
 *   - "Win by 2" indefinitely — NO 15-round cap (can reach 16–14, 20–18, 23–21, etc.).
 *   - Played in sets of 2 rounds (1 Attack + 1 Defense):
 *     - At 12–12 (R25, OT1-1): teams return to their starting Half-1 sides (parity 0).
 *     - After R25 (13–12, R26, OT1-2): sides swap (parity 1).
 *     - If tied 13–13 (R27, OT2-1): sides swap back to Half-1 sides (parity 0), and so on!
 */

export const MAX_REGULATION_SCORE = 13;
export const OVERTIME_TRIGGER_SCORE = 12;
/** Safety sanity ceiling against corrupt OCR digits (VCT OT has no fixed score cap) */
export const MAX_SAFE_SCORE = 99;

export function isOvertimeScore(left: number, right: number): boolean {
  return left >= OVERTIME_TRIGGER_SCORE && right >= OVERTIME_TRIGGER_SCORE;
}

export function isValorantMatchDecided(left: number, right: number): boolean {
  const high = Math.max(left, right);
  const low = Math.min(left, right);
  const diff = high - low;

  if (low >= OVERTIME_TRIGGER_SCORE) {
    // True VCT Overtime: must reach >= 14 AND lead by at least 2 rounds
    return high >= 14 && diff >= 2;
  }

  // Regulation: first to 13 wins
  return high >= MAX_REGULATION_SCORE;
}

export function canIncrementTeamScore(
  side: "left" | "right",
  left: number,
  right: number
): boolean {
  if (isValorantMatchDecided(left, right)) return false;

  const target = side === "left" ? left : right;
  const opponent = side === "left" ? right : left;
  const next = target + 1;

  if (next > MAX_SAFE_SCORE) return false;
  if (next > MAX_REGULATION_SCORE && opponent < OVERTIME_TRIGGER_SCORE) {
    return false;
  }
  return true;
}

export function clampValorantScores(
  rawLeft: number,
  rawRight: number
): { left: number; right: number } {
  let left = Number.isFinite(rawLeft)
    ? Math.max(0, Math.min(MAX_SAFE_SCORE, Math.trunc(rawLeft)))
    : 0;
  let right = Number.isFinite(rawRight)
    ? Math.max(0, Math.min(MAX_SAFE_SCORE, Math.trunc(rawRight)))
    : 0;

  // Outside 12-12 Overtime, no team may exceed 13
  if (Math.min(left, right) < OVERTIME_TRIGGER_SCORE) {
    left = Math.min(MAX_REGULATION_SCORE, left);
    right = Math.min(MAX_REGULATION_SCORE, right);
  } else {
    // Inside Overtime (both >= 12), lead can never exceed 2 rounds (win by 2 stops match)
    if (left - right > 2) {
      left = right + 2;
    } else if (right - left > 2) {
      right = left + 2;
    }
  }

  return { left, right };
}

/**
 * Returns side-orientation parity for a live score state:
 * - 0 = Half-1 sides (R1–R12, and odd OT rounds: R25 [12-12], R27 [13-13], R29 [14-14], ...)
 * - 1 = Half-2 sides (R13–R24, and even OT rounds: R26 [13-12], R28 [14-13], R30 [15-14], ...)
 * When the match is already decided, holds the parity of the final played round so no spurious
 * swap happens on match conclusion or when undoing the final winning round.
 */
export function getSideParityForScore(left: number, right: number): 0 | 1 {
  const completed = Math.max(0, Math.trunc(left) + Math.trunc(right));
  const effective =
    completed > 0 && isValorantMatchDecided(left, right)
      ? completed - 1
      : completed;

  if (effective < 12) return 0;
  if (effective < 24) return 1;
  return ((effective - 24) % 2 === 0 ? 0 : 1) as 0 | 1;
}

export function shouldSwapSidesForScoreChange(
  prevLeft: number,
  prevRight: number,
  nextLeft: number,
  nextRight: number
): boolean {
  return (
    getSideParityForScore(prevLeft, prevRight) !==
    getSideParityForScore(nextLeft, nextRight)
  );
}

/**
 * Computes the compact VCT Overtime 2-round window for the Buy Phase HUD.
 * Returns null during regulation (< 12-12).
 * Examples:
 * - 12-12 -> OT 1, rounds [25, 26], activeRound 25
 * - 13-12 -> OT 1, rounds [25, 26], activeRound 26
 * - 14-12 -> OT 1, rounds [25, 26], activeRound null (final)
 * - 13-13 -> OT 2, rounds [27, 28], activeRound 27
 * - 18-18 -> OT 7, rounds [37, 38], activeRound 37
 */
export function getOvertimeRoundWindow(
  left: number,
  right: number
): {
  otSetNumber: number;
  rounds: [number, number];
  activeRound: number | null;
} | null {
  if (!isOvertimeScore(left, right)) return null;
  const completed = left + right;
  const decided = isValorantMatchDecided(left, right);
  const otSetNumber = decided
    ? Math.max(1, Math.floor((completed - 25) / 2) + 1)
    : Math.max(1, Math.floor((completed - 24) / 2) + 1);
  const firstRound = 24 + (otSetNumber - 1) * 2 + 1;
  return {
    otSetNumber,
    rounds: [firstRound, firstRound + 1],
    activeRound: decided ? null : completed + 1,
  };
}

export function getMatchScoreStatus(
  left: number,
  right: number
): { label: string; tone: "final" | "overtime" | "matchpoint" } | null {
  if (isValorantMatchDecided(left, right)) {
    return { label: "FINAL", tone: "final" };
  }
  if (isOvertimeScore(left, right)) {
    const diff = Math.abs(left - right);
    if (diff === 1) {
      return { label: "OT • MATCH POINT", tone: "matchpoint" };
    }
    const otSet = Math.floor((left + right - 24) / 2) + 1;
    return { label: `OT ${otSet} • WIN BY 2`, tone: "overtime" };
  }
  if (left === OVERTIME_TRIGGER_SCORE || right === OVERTIME_TRIGGER_SCORE) {
    return { label: "MATCH POINT", tone: "matchpoint" };
  }
  return null;
}
