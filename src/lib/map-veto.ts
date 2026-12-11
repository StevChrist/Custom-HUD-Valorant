import type {
  BestOfFormat,
  MapVetoBan,
  MapVetoPick,
  MapVetoState,
  OverlayState,
  SeriesMapEntry,
  ValorantMap,
} from "@/types/overlay";
import { getSeriesTargetWins } from "@/lib/stats";

/** Standard VCT 7-map competitive structure per Best-Of format */
export function getVetoCountsForBestOf(bestOf: BestOfFormat): {
  banCount: number;
  pickCount: number;
} {
  if (bestOf === 1) return { banCount: 6, pickCount: 1 };
  if (bestOf === 5) return { banCount: 2, pickCount: 5 };
  return { banCount: 4, pickCount: 3 };
}

export function createSeriesId(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `SER-${stamp}-${rand}`;
}

export function buildEmptyMapVeto(
  bestOf: BestOfFormat,
  firstTurn: "left" | "right" = "left"
): MapVetoState {
  const other: "left" | "right" = firstTurn === "left" ? "right" : "left";
  const { banCount, pickCount } = getVetoCountsForBestOf(bestOf);

  const bans: MapVetoBan[] = Array.from({ length: banCount }, (_, i) => ({
    id: `ban-${i + 1}`,
    team: i % 2 === 0 ? firstTurn : other,
    mapId: null,
  }));

  const picks: MapVetoPick[] = Array.from({ length: pickCount }, (_, i) => {
    const isDecider = i === pickCount - 1;
    const pickedBy: "left" | "right" | "decider" = isDecider
      ? "decider"
      : i % 2 === 0
        ? firstTurn
        : other;
    // In Valorant, the opponent of the map picker chooses starting side; default opponent to DEF
    const defTeam: "left" | "right" =
      pickedBy === "left"
        ? "right"
        : pickedBy === "right"
          ? "left"
          : firstTurn;
    return {
      id: `pick-${i + 1}`,
      mapId: null,
      pickedBy,
      defTeam,
    };
  });

  return {
    firstTurn,
    bans,
    picks,
    activeMapIndex: 0,
  };
}

/**
 * Resizes an existing MapVetoState cleanly when operator changes BO1 / BO3 / BO5 or firstTurn,
 * preserving already-selected maps wherever slots overlap.
 */
export function resizeMapVetoForBestOf(
  current: MapVetoState | undefined,
  bestOf: BestOfFormat,
  firstTurnOverride?: "left" | "right"
): MapVetoState {
  const firstTurn = firstTurnOverride ?? current?.firstTurn ?? "left";
  const template = buildEmptyMapVeto(bestOf, firstTurn);
  if (!current) return template;

  const bans = template.bans.map((slot, idx) => ({
    ...slot,
    mapId: current.bans[idx]?.mapId ?? null,
  }));

  const picks = template.picks.map((slot, idx) => {
    const prev = current.picks[idx];
    if (!prev) return slot;
    return {
      ...slot,
      mapId: prev.mapId ?? null,
      defTeam: prev.defTeam ?? slot.defTeam,
    };
  });

  const activeMapIndex = Math.max(
    0,
    Math.min(picks.length - 1, current.activeMapIndex ?? 0)
  );

  return {
    firstTurn,
    bans,
    picks,
    activeMapIndex,
  };
}

/**
 * Single Source of Truth synchronization from Map Veto -> Series Maps, Active MapId,
 * Starting ATK/DEF Sides (for Draft Pick, In-Game HUD, and After Match).
 */
export function syncMapVetoToState(
  state: OverlayState,
  nextVeto: MapVetoState,
  maps: ValorantMap[],
  options?: { applySides?: boolean }
): OverlayState {
  const mapsById = new Map(maps.map((m) => [m.uuid, m]));
  const picks = nextVeto.picks;
  const activeIdx = Math.max(
    0,
    Math.min(Math.max(0, picks.length - 1), nextVeto.activeMapIndex)
  );

  const prevSeries = state.inGame.seriesMaps ?? [];
  const nextSeriesMaps: SeriesMapEntry[] = picks.map((pick, idx) => {
    const prevEntry = prevSeries[idx];
    const resolvedMap = pick.mapId ? mapsById.get(pick.mapId) : undefined;
    const mapName = resolvedMap
      ? resolvedMap.displayName.toUpperCase()
      : prevEntry?.mapName || `MAP ${idx + 1}`;

    const isCompleted =
      idx < activeIdx ||
      (prevEntry?.status === "completed" &&
        idx !== activeIdx &&
        prevEntry.leftScore !== null &&
        prevEntry.rightScore !== null);

    let status: SeriesMapEntry["status"];
    if (isCompleted) {
      status = "completed";
    } else if (idx === activeIdx) {
      status = "current";
    } else if (idx === picks.length - 1 && picks.length > 1) {
      status = "decider";
    } else {
      status = "next";
    }

    return {
      id: `m${idx + 1}`,
      mapName,
      status,
      pickedBy: pick.pickedBy,
      leftScore: status === "completed" ? (prevEntry?.leftScore ?? 0) : null,
      rightScore: status === "completed" ? (prevEntry?.rightScore ?? 0) : null,
    };
  });

  const activePick = picks[activeIdx];
  const nextMapId = activePick?.mapId || state.mapId;
  const applySides = options?.applySides !== false;

  const nextLeftSide =
    applySides && activePick
      ? activePick.defTeam === "left"
        ? "DEF"
        : "ATK"
      : state.leftTeam.side;
  const nextRightSide =
    applySides && activePick
      ? activePick.defTeam === "right"
        ? "DEF"
        : "ATK"
      : state.rightTeam.side;

  const nextUpcoming = nextSeriesMaps.find((m) => m.status === "next");
  const deciderEntry = nextSeriesMaps.find((m) => m.status === "decider");

  return {
    ...state,
    mapId: nextMapId,
    afterMatchMapId: null,
    mapVeto: {
      ...nextVeto,
      activeMapIndex: activeIdx,
    },
    leftTeam: {
      ...state.leftTeam,
      side: nextLeftSide,
    },
    rightTeam: {
      ...state.rightTeam,
      side: nextRightSide,
    },
    inGame: {
      ...state.inGame,
      seriesMaps: nextSeriesMaps,
      nextMapName: nextUpcoming?.mapName ?? state.inGame.nextMapName,
      deciderMapName: deciderEntry?.mapName ?? state.inGame.deciderMapName,
    },
  };
}

/**
 * Evaluates what the next tournament step should be after the current map ends:
 * - BO1 -> always "new-series" (archive + fresh reset back to 1. Setup)
 * - BO3 / BO5 -> "next-map" if neither team has won the series yet and another map remains,
 *   otherwise "new-series" (series concluded -> archive + fresh reset back to 1. Setup).
 */
export function evaluateNextMatchFlow(state: OverlayState): {
  mode: "next-map" | "new-series";
  currentMapNumber: number;
  nextMapNumber: number;
  projectedLeftSeries: number;
  projectedRightSeries: number;
  targetWins: number;
  seriesWinner: "left" | "right" | null;
} {
  const targetWins = getSeriesTargetWins(state.bestOf);
  const currentIdx = Math.max(0, state.mapVeto?.activeMapIndex ?? 0);
  const currentMapNumber = currentIdx + 1;
  const totalSeriesMaps = Math.max(
    state.bestOf,
    state.mapVeto?.picks.length ?? state.bestOf
  );

  // Project series score assuming current map winner gets +1 map win
  const mapWinner: "left" | "right" | null =
    state.leftTeam.matchScore > state.rightTeam.matchScore
      ? "left"
      : state.rightTeam.matchScore > state.leftTeam.matchScore
        ? "right"
        : null;

  const currentMapEntry = state.inGame.seriesMaps?.[currentIdx];
  const alreadyCounted = currentMapEntry?.status === "completed";

  const projectedLeftSeries = Math.min(
    targetWins,
    state.leftTeam.seriesScore + (!alreadyCounted && mapWinner === "left" ? 1 : 0)
  );
  const projectedRightSeries = Math.min(
    targetWins,
    state.rightTeam.seriesScore +
      (!alreadyCounted && mapWinner === "right" ? 1 : 0)
  );

  const seriesWinner: "left" | "right" | null =
    projectedLeftSeries >= targetWins
      ? "left"
      : projectedRightSeries >= targetWins
        ? "right"
        : null;

  const canAdvanceMap =
    state.bestOf > 1 &&
    seriesWinner === null &&
    currentIdx + 1 < totalSeriesMaps;

  return {
    mode: canAdvanceMap ? "next-map" : "new-series",
    currentMapNumber,
    nextMapNumber: currentMapNumber + 1,
    projectedLeftSeries,
    projectedRightSeries,
    targetWins,
    seriesWinner,
  };
}
