import type {
  BestOfFormat,
  PlayerSlot,
  ResolvedMatchResult,
  RoundHistoryEntry,
  TeamState,
} from "@/types/overlay";

/**
 * Returns the active players on a team (1..5), supporting 1v1, 2v2, 3v3, 4v4, 5v5, or asymmetric lobbies.
 * Always falls back to the first slot if none are marked active so overlays never crash.
 */
export function getActivePlayers(team: TeamState): PlayerSlot[] {
  const active = team.players.filter((p) => p.active !== false);
  if (active.length > 0) return active;
  return team.players.slice(0, 1);
}

/**
 * Returns the number of map wins needed to win a series (1/2/3).
 */
export function getSeriesTargetWins(bestOf: BestOfFormat): number {
  if (bestOf === 1) return 1;
  if (bestOf === 3) return 2;
  return 3;
}

/**
 * Resolves WIN / LOSS / DRAW for a team from match scores unless overridden.
 */
export function resolveTeamResult(
  team: TeamState,
  opponent: TeamState
): ResolvedMatchResult {
  if (team.resultOverride !== "auto") {
    return team.resultOverride;
  }
  if (team.matchScore > opponent.matchScore) return "WIN";
  if (team.matchScore < opponent.matchScore) return "LOSS";
  return "DRAW";
}

export interface ResolvedTeamRoster {
  mvp: PlayerSlot;
  others: PlayerSlot[];
  totalActive: number;
}

/**
 * Resolves the MVP and remaining active players for the After Match overlay.
 * Dynamically adapts to 1v1 (0 others), 2v2 (1 other), ..., 5v5 (4 others).
 */
export function resolveAfterMatchRoster(
  team: TeamState,
  autoSort: boolean
): ResolvedTeamRoster {
  const players = [...getActivePlayers(team)];
  if (players.length === 0) {
    throw new Error("Team must contain at least one player slot.");
  }

  const comparePerformance = (a: PlayerSlot, b: PlayerSlot) => {
    if (b.acs !== a.acs) return b.acs - a.acs;
    if (b.kills !== a.kills) return b.kills - a.kills;
    if (a.deaths !== b.deaths) return a.deaths - b.deaths;
    return b.firstKills - a.firstKills;
  };

  let mvp: PlayerSlot;
  if (team.mvpOverridePlayerId) {
    mvp =
      players.find((p) => p.id === team.mvpOverridePlayerId) ??
      (autoSort ? [...players].sort(comparePerformance)[0] : players[0]);
  } else if (autoSort) {
    mvp = [...players].sort(comparePerformance)[0];
  } else {
    mvp = players[0];
  }

  const remaining = players.filter((p) => p.id !== mvp.id);
  const others = autoSort ? remaining.sort(comparePerformance) : remaining;

  return {
    mvp,
    others: others.slice(0, 4),
    totalActive: players.length,
  };
}

export function formatKD(kills: number, deaths: number): string {
  const k = Number.isFinite(kills) ? Math.max(0, Math.trunc(kills)) : 0;
  const d = Number.isFinite(deaths) ? Math.max(0, Math.trunc(deaths)) : 0;
  return `${k}/${d}`;
}

export function formatKDRatio(kills: number, deaths: number): string {
  const k = Math.max(0, kills);
  const d = Math.max(0, deaths);
  if (d === 0) return k > 0 ? `${k}.00` : "0.00";
  return (k / d).toFixed(2);
}

/**
 * Normalizes or automatically derives a crisp Valorant esports short team tag (MAX 5 chars).
 * Examples:
 * - "JADE" -> "JADE"
 * - "NEMESIS" -> "NMS"
 * - "NEMESIS GAMING" -> "NMSG"
 * - "PAPER REX" -> "PRX"
 * - "TEAM LIQUID" -> "TL" / "TLQD"
 */
export function deriveTeamTag(
  teamName: string,
  explicitTag?: string | null
): string {
  const manual = (explicitTag ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 5);
  if (manual.length > 0) return manual;

  const cleaned = (teamName || "TEAM")
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .trim();
  if (!cleaned) return "TEAM";

  const words = cleaned.split(/\s+/).filter(Boolean);
  const squeezeWord = (w: string, maxLen: number): string => {
    if (w.length <= maxLen) return w;
    const first = w[0];
    const restConsonants = w
      .slice(1)
      .replace(/[AEIOU]/g, "")
      .replace(/(.)\1+/g, "$1");
    const built = (first + restConsonants).slice(0, maxLen);
    return built.length >= 2 ? built : w.slice(0, maxLen);
  };

  if (words.length === 1) {
    const w = words[0];
    if (w.length <= 5) return w;
    return squeezeWord(w, 3);
  }

  if (words.length === 2) {
    const [w1, w2] = words;
    if (w1.length >= 6) {
      // e.g. "NEMESIS GAMING" -> "NMS" + "G" = "NMSG"
      return (squeezeWord(w1, 3) + w2[0]).slice(0, 5);
    }
    if (w1.length <= 3 && w2.length <= 2) {
      return (w1 + w2).slice(0, 5);
    }
    // e.g. "PAPER REX" -> "PPRX" or "TEAM LIQUID" -> "TLQD"
    const tail = squeezeWord(w2, 3);
    return (w1[0] + tail).slice(0, 5);
  }

  // 3+ words: initials up to 5 letters (e.g. "GABUT SOCIETY ESPORTS" -> "GSE")
  return words
    .map((w) => w[0])
    .join("")
    .slice(0, 5);
}

/**
 * Splits a full team name cleanly into 1 or 2 stacked display lines for Buy Phase watermarks.
 * Single short/medium word -> 1 line ("NEMESIS")
 * Multi-word or long name -> 2 balanced lines ("NEMESIS" / "GAMING")
 */
export function splitWatermarkLines(teamName: string): string[] {
  const cleaned = (teamName || "TEAM").trim().toUpperCase();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [cleaned || "TEAM"];
  if (words.length === 2) return [words[0], words[1]];

  // Balance 3+ words across 2 lines by character length
  let bestSplit = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const l1 = words.slice(0, i).join(" ").length;
    const l2 = words.slice(i).join(" ").length;
    const diff = Math.abs(l1 - l2);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplit = i;
    }
  }
  return [words.slice(0, bestSplit).join(" "), words.slice(bestSplit).join(" ")];
}

/**
 * Estimates ACS from live K/D/A + First Kills + total rounds when OCR ACS isn't read yet.
 */
export function estimatePlayerAcs(
  player: PlayerSlot,
  totalRounds: number
): number {
  const rounds = Math.max(1, totalRounds);
  const combatScore =
    player.kills * 155 +
    player.firstKills * 35 +
    player.assists * 25 +
    Math.max(0, player.kills - player.deaths) * 10;
  return Math.max(0, Math.round(combatScore / rounds));
}

export interface TeamObjectiveStats {
  postPlantWins: number;
  postPlantTotal: number;
  defuses: number;
  autoPostPlantWins: number;
  autoPostPlantTotal: number;
  autoDefuses: number;
  isOverridden: boolean;
}

export interface ResolvedMatchObjectives {
  left: TeamObjectiveStats;
  right: TeamObjectiveStats;
}

/**
 * Automatically derives Post-Plants (wins / total plants) and Defuses for both teams
 * from Round History, while cleanly honoring optional manual overrides on TeamState.
 */
export function resolveMatchObjectives(
  leftTeam: TeamState,
  rightTeam: TeamState,
  roundHistory: RoundHistoryEntry[] | undefined
): ResolvedMatchObjectives {
  let autoLeftPPWins = 0;
  let autoLeftPPTotal = 0;
  let autoLeftDefuses = 0;
  let autoRightPPWins = 0;
  let autoRightPPTotal = 0;
  let autoRightDefuses = 0;

  for (const r of roundHistory ?? []) {
    if (r.winType === "detonated") {
      if (r.winner === "left") {
        autoLeftPPWins += 1;
        autoLeftPPTotal += 1;
      } else {
        autoRightPPWins += 1;
        autoRightPPTotal += 1;
      }
    } else if (r.winType === "defused") {
      if (r.winner === "left") {
        autoLeftDefuses += 1;
        autoRightPPTotal += 1;
      } else {
        autoRightDefuses += 1;
        autoLeftPPTotal += 1;
      }
    } else if (r.spikePlantedBy === "left") {
      autoLeftPPTotal += 1;
      if (r.winner === "left") {
        autoLeftPPWins += 1;
      }
    } else if (r.spikePlantedBy === "right") {
      autoRightPPTotal += 1;
      if (r.winner === "right") {
        autoRightPPWins += 1;
      }
    }
  }

  const resolveSide = (
    team: TeamState,
    autoWins: number,
    autoTotal: number,
    autoDefuses: number
  ): TeamObjectiveStats => {
    const hasWinsOv =
      typeof team.postPlantWinsOverride === "number" &&
      Number.isFinite(team.postPlantWinsOverride);
    const hasTotalOv =
      typeof team.postPlantTotalOverride === "number" &&
      Number.isFinite(team.postPlantTotalOverride);
    const hasDefOv =
      typeof team.defusesOverride === "number" &&
      Number.isFinite(team.defusesOverride);

    const postPlantWins = hasWinsOv
      ? Math.max(0, Math.trunc(team.postPlantWinsOverride!))
      : autoWins;
    const rawTotal = hasTotalOv
      ? Math.max(0, Math.trunc(team.postPlantTotalOverride!))
      : autoTotal;
    const postPlantTotal = Math.max(postPlantWins, rawTotal);
    const defuses = hasDefOv
      ? Math.max(0, Math.trunc(team.defusesOverride!))
      : autoDefuses;

    return {
      postPlantWins,
      postPlantTotal,
      defuses,
      autoPostPlantWins: autoWins,
      autoPostPlantTotal: autoTotal,
      autoDefuses,
      isOverridden: hasWinsOv || hasTotalOv || hasDefOv,
    };
  };

  return {
    left: resolveSide(
      leftTeam,
      autoLeftPPWins,
      autoLeftPPTotal,
      autoLeftDefuses
    ),
    right: resolveSide(
      rightTeam,
      autoRightPPWins,
      autoRightPPTotal,
      autoRightDefuses
    ),
  };
}
