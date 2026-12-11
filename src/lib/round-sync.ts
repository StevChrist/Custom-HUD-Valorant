import type {
  OverlayState,
  RoundHistoryEntry,
  RoundWinType,
  TeamSide,
  TeamState,
} from "@/types/overlay";
import {
  canIncrementTeamScore,
  clampValorantScores,
  shouldSwapSidesForScoreChange,
} from "@/lib/valorant-rules";

export interface SyncedRoundWinOptions {
  /** Explicit win type from Control Panel selector; omit for quick WIN button so TAB OCR auto-refines it */
  explicitWinType?: RoundWinType;
  /** Trigger the 4.8s ROUND WIN overlay banner (default true) */
  showBanner?: boolean;
  /** Immediately transition HUD to Buy Phase & revive players (default false for banner button, true for +1 Round Control) */
  transitionToBuy?: boolean;
  /** Override clock timestamp for deterministic tests */
  now?: number;
}

export interface SyncedRoundWinResult {
  state: OverlayState;
  didIncrement: boolean;
  wonRoundNumber: number;
}

function flipSide(side: TeamSide): TeamSide {
  return side === "ATK" ? "DEF" : "ATK";
}

function reviveTeamPlayers(team: TeamState): TeamState {
  return {
    ...team,
    players: team.players.map((p) => ({
      ...p,
      alive: true,
      hp: 100,
      hasSpike: false,
    })),
  };
}

/**
 * Aligns existing round history cleanly to match the current scoreboard totals
 * before appending a newly won round, avoiding duplicates or gaps.
 */
function normalizeHistoryBeforeIncrement(
  existing: RoundHistoryEntry[],
  prevLeft: number,
  prevRight: number
): RoundHistoryEntry[] {
  let hist = [...existing].sort((a, b) => a.roundNumber - b.roundNumber);
  const prevTotal = prevLeft + prevRight;

  if (hist.length > prevTotal) {
    const trimmed: RoundHistoryEntry[] = [];
    let lKeep = prevLeft;
    let rKeep = prevRight;
    for (const item of hist) {
      if (item.winner === "left" && lKeep > 0) {
        trimmed.push(item);
        lKeep -= 1;
      } else if (item.winner === "right" && rKeep > 0) {
        trimmed.push(item);
        rKeep -= 1;
      }
    }
    hist = trimmed.map((item, idx) => ({ ...item, roundNumber: idx + 1 }));
  }

  const curLeftWins = hist.filter((h) => h.winner === "left").length;
  const curRightWins = hist.filter((h) => h.winner === "right").length;
  const missingLeft = Math.max(0, prevLeft - curLeftWins);
  const missingRight = Math.max(0, prevRight - curRightWins);
  let nextIdx = hist.reduce((mx, h) => Math.max(mx, h.roundNumber), 0) + 1;

  for (let i = 0; i < missingLeft; i += 1) {
    hist.push({
      roundNumber: nextIdx++,
      winner: "left",
      winType: "elim",
      spikePlantedBy: null,
      pendingOcrWinType: true,
    });
  }
  for (let i = 0; i < missingRight; i += 1) {
    hist.push({
      roundNumber: nextIdx++,
      winner: "right",
      winType: "elim",
      spikePlantedBy: null,
      pendingOcrWinType: true,
    });
  }

  return hist;
}

/**
 * Single source of truth for awarding a Round Win from ANY UI surface
 * (Mobile /hud Deck WIN button, InGameEditor ROUND WIN banner button, or +1 Round Control):
 * - Prevents accidental fat-finger double-scoring during the active 4.8s ROUND WIN banner window.
 * - Increments score under official VCT Valorant rules (first to 13, Win by 2 in OT).
 * - Appends round history marked `pendingOcrWinType: true` (unless explicitWinType supplied)
 *   so TAB Overview OCR seamlessly upgrades it to exact `elim` / `defused` / `detonated` / `time` + Post-Plant tracking!
 * - Automatically swaps ATK/DEF at Halftime (R12->R13) & every Overtime round (12-12+) while
 *   preserving the winning round's side on the Round Win celebration banner.
 * - Stamps `lastManualWinAt` / `lastManualWinTotal` so live top-bar OCR lag (1-5s) never rolls back the score.
 */
export function applySyncedRoundWin(
  state: OverlayState,
  winner: "left" | "right",
  options: SyncedRoundWinOptions = {}
): SyncedRoundWinResult {
  const {
    explicitWinType,
    showBanner = true,
    transitionToBuy = false,
    now = Date.now(),
  } = options;

  const { leftTeam, rightTeam, inGame } = state;
  const prevLeft = leftTeam.matchScore;
  const prevRight = rightTeam.matchScore;
  const preSwapWinnerSide: TeamSide =
    winner === "left" ? leftTeam.side : rightTeam.side;

  // Guard 1: Ignore duplicate tap on the same team while its 4.8s ROUND WIN banner is already live
  const existingBanner = inGame.activeBanner;
  const isSameWinBannerLive =
    showBanner &&
    existingBanner?.type === "round-win" &&
    existingBanner.team === winner &&
    (existingBanner.durationMs === null ||
      now < existingBanner.triggeredAt + existingBanner.durationMs);

  if (isSameWinBannerLive) {
    return {
      state,
      didIncrement: false,
      wonRoundNumber:
        existingBanner.roundNumber ?? Math.max(1, prevLeft + prevRight),
    };
  }

  // Guard 2: Respect Valorant match win ceiling (still allow replaying celebration banner if match already won)
  const canIncrement = canIncrementTeamScore(winner, prevLeft, prevRight);
  if (!canIncrement) {
    const decidedRound = Math.max(1, prevLeft + prevRight);
    return {
      state: showBanner
        ? {
            ...state,
            inGame: {
              ...inGame,
              activeBanner: {
                type: "round-win",
                team: winner,
                side: preSwapWinnerSide,
                triggeredAt: now,
                durationMs: 4800,
                roundNumber: decidedRound,
              },
            },
          }
        : state,
      didIncrement: false,
      wonRoundNumber: decidedRound,
    };
  }

  const rawNextLeft = winner === "left" ? prevLeft + 1 : prevLeft;
  const rawNextRight = winner === "right" ? prevRight + 1 : prevRight;
  const { left: nextLeft, right: nextRight } = clampValorantScores(
    rawNextLeft,
    rawNextRight
  );
  const wonRoundNumber = Math.max(1, nextLeft + nextRight);

  const wasSpike = inGame.phase === "spike";
  const inferredWinType: RoundWinType =
    explicitWinType ??
    (wasSpike
      ? preSwapWinnerSide === "ATK"
        ? "detonated"
        : "defused"
      : "elim");

  const spikePlantedBy: "left" | "right" | null =
    inferredWinType === "detonated"
      ? winner
      : inferredWinType === "defused"
        ? winner === "left"
          ? "right"
          : "left"
        : inferredWinType === "time"
          ? null
          : wasSpike
            ? leftTeam.side === "ATK"
              ? "left"
              : "right"
            : null;

  const baseHistory = normalizeHistoryBeforeIncrement(
    inGame.roundHistory,
    prevLeft,
    prevRight
  ).filter((item) => item.roundNumber !== wonRoundNumber);

  const nextHistory: RoundHistoryEntry[] = [
    ...baseHistory,
    {
      roundNumber: wonRoundNumber,
      winner,
      winType: inferredWinType,
      spikePlantedBy,
      pendingOcrWinType: !explicitWinType,
      manuallyEdited: Boolean(explicitWinType),
    },
  ].sort((a, b) => a.roundNumber - b.roundNumber);

  const swapSides = shouldSwapSidesForScoreChange(
    prevLeft,
    prevRight,
    nextLeft,
    nextRight
  );

  const nextLeftTeamBase = transitionToBuy
    ? reviveTeamPlayers(leftTeam)
    : leftTeam;
  const nextRightTeamBase = transitionToBuy
    ? reviveTeamPlayers(rightTeam)
    : rightTeam;

  const nextState: OverlayState = {
    ...state,
    leftTeam: {
      ...nextLeftTeamBase,
      side: swapSides ? flipSide(leftTeam.side) : leftTeam.side,
      matchScore: nextLeft,
    },
    rightTeam: {
      ...nextRightTeamBase,
      side: swapSides ? flipSide(rightTeam.side) : rightTeam.side,
      matchScore: nextRight,
    },
    inGame: {
      ...inGame,
      roundNumber: wonRoundNumber + 1,
      roundHistory: nextHistory,
      lastManualWinAt: now,
      lastManualWinTotal: wonRoundNumber,
      preSpikeSnapshot: null,
      ...(transitionToBuy
        ? {
            phase: "buy" as const,
            showTabOverview: true,
            roundTimer: {
              ...inGame.roundTimer,
              durationSeconds: inGame.buyDurationSeconds ?? 30,
              remainingSeconds: inGame.buyDurationSeconds ?? 30,
              running: true,
              startedAt: now,
              displayFormat: "mmss" as const,
            },
          }
        : {}),
      ...(showBanner
        ? {
            activeBanner: {
              type: "round-win" as const,
              team: winner,
              side: preSwapWinnerSide,
              triggeredAt: now,
              durationMs: 4800,
              roundNumber: wonRoundNumber,
            },
          }
        : {}),
    },
  };

  return {
    state: nextState,
    didIncrement: true,
    wonRoundNumber,
  };
}

/**
 * Intelligently merges TAB Overview OCR round history into existing state:
 * - Automatically upgrades any `pendingOcrWinType` round (e.g. from clicking WIN button!)
 *   with the exact OCR winType (`elim` / `detonated` / `defused` / `time`) and `spikePlantedBy`.
 * - Preserves a freshly awarded manual round if TAB was briefly scanned before Valorant drew its icon.
 * - Preserves earlier rounds if OCR only saw an Overtime subset.
 * - Respects explicit manual timeline edits (`manuallyEdited: true`) when winner matches.
 */
export function mergeOcrRoundHistory(
  existing: RoundHistoryEntry[],
  ocrEntries: RoundHistoryEntry[],
  targetTotalRounds: number
): RoundHistoryEntry[] {
  if (targetTotalRounds <= 0 && ocrEntries.length === 0) {
    return [];
  }

  const existingMap = new Map<number, RoundHistoryEntry>();
  for (const item of existing) {
    existingMap.set(item.roundNumber, item);
  }

  const mergedMap = new Map<number, RoundHistoryEntry>();
  const minOcrRound =
    ocrEntries.length > 0
      ? Math.min(...ocrEntries.map((e) => e.roundNumber))
      : Infinity;

  // 1. Preserve earlier rounds before OCR window (e.g. Overtime partial TAB view)
  //    AND preserve freshly clicked manual pending rounds up to targetTotalRounds
  for (const prev of existing) {
    if (prev.roundNumber > targetTotalRounds && targetTotalRounds > 0) {
      continue;
    }
    if (prev.roundNumber < minOcrRound || prev.pendingOcrWinType) {
      mergedMap.set(prev.roundNumber, prev);
    }
  }

  // 2. Merge every TAB OCR verified round — always upgrading `pendingOcrWinType`!
  for (const ocr of ocrEntries) {
    const prev = existingMap.get(ocr.roundNumber);

    if (
      prev &&
      prev.manuallyEdited &&
      !prev.pendingOcrWinType &&
      prev.winner === ocr.winner
    ) {
      mergedMap.set(ocr.roundNumber, prev);
      continue;
    }

    const derivedSpikePlantedBy: "left" | "right" | null =
      ocr.winType === "detonated"
        ? ocr.winner
        : ocr.winType === "defused"
          ? ocr.winner === "left"
            ? "right"
            : "left"
          : ocr.winType === "time"
            ? null
            : ocr.spikePlantedBy !== undefined && ocr.spikePlantedBy !== null
              ? ocr.spikePlantedBy
              : prev?.spikePlantedBy ?? null;

    mergedMap.set(ocr.roundNumber, {
      roundNumber: ocr.roundNumber,
      winner: ocr.winner,
      winType: ocr.winType,
      spikePlantedBy: derivedSpikePlantedBy,
      pendingOcrWinType: false,
      manuallyEdited: false,
    });
  }

  return Array.from(mergedMap.values()).sort(
    (a, b) => a.roundNumber - b.roundNumber
  );
}
