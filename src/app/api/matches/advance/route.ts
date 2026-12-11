import { NextResponse } from "next/server";
import {
  listMatchResults,
  logActivity,
  saveMatchResult,
} from "@/lib/db";
import { getActorFromRequest, getClientIp } from "@/lib/request-meta";
import { getOverlayState, updateOverlayState } from "@/lib/store";
import { getValorantCatalog } from "@/lib/valorant";
import {
  buildEmptyMapVeto,
  createSeriesId,
  syncMapVetoToState,
} from "@/lib/map-veto";
import { getSeriesTargetWins } from "@/lib/stats";
import { buildExclusiveVisibility } from "@/lib/overlay-visibility";
import { DEFAULT_ROUND_TIMER, DEFAULT_TIMER, WEAPON_IDS } from "@/lib/defaults";
import type {
  MatchRecord,
  OverlayState,
  PlayerSlot,
  TeamState,
  ValorantMap,
} from "@/types/overlay";

export const dynamic = "force-dynamic";

function resetPlayersForNewMap(
  players: PlayerSlot[],
  resetNames: boolean
): PlayerSlot[] {
  return players.map((p, idx) => ({
    ...p,
    name: resetNames ? `PLAYER ${idx + 1}` : p.name,
    agentId: null,
    pickStatus: "empty",
    lockedAt: null,
    kills: 0,
    deaths: 0,
    assists: 0,
    acs: 0,
    firstKills: 0,
    alive: true,
    hp: 100,
    armor: 0,
    credits: 800,
    spent: 0,
    weaponId: WEAPON_IDS.classic,
    ultPoints: 0,
    abilityCharges: [1, 1, 1],
    hasSpike: false,
  }));
}

function resetTeamForNextMap(team: TeamState, nextSeriesScore: number): TeamState {
  return {
    ...team,
    seriesScore: nextSeriesScore,
    matchScore: 0,
    resultOverride: "auto",
    mvpOverridePlayerId: null,
    postPlantWinsOverride: null,
    postPlantTotalOverride: null,
    defusesOverride: null,
    players: resetPlayersForNewMap(team.players, false),
  };
}

function resetTeamForFreshSeries(
  team: TeamState,
  fallbackName: string,
  defaultSide: "ATK" | "DEF",
  keepTeams: boolean
): TeamState {
  return {
    ...team,
    name: keepTeams ? team.name : fallbackName,
    logoUrl: keepTeams ? team.logoUrl : null,
    side: defaultSide,
    seriesScore: 0,
    matchScore: 0,
    resultOverride: "auto",
    mvpOverridePlayerId: null,
    postPlantWinsOverride: null,
    postPlantTotalOverride: null,
    defusesOverride: null,
    players: resetPlayersForNewMap(team.players, !keepTeams),
  };
}

/**
 * Atomic tournament workflow endpoint:
 * - action: "next-map" -> Saves current map to SQLite History, marks it completed in seriesMaps,
 *   increments winner's seriesScore, advances Map Veto to next map + syncs MapId & Starting Sides,
 *   and resets agents/KDA/scores/roundHistory cleanly -> ready for Draft Pick!
 * - action: "finish-and-reset" -> Saves final map to SQLite History (unless skipSave), then resets
 *   the entire match cleanly back to Step 1 (Setup) while preserving Tournament branding/sponsors!
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: "next-map" | "finish-and-reset";
      keepTeams?: boolean;
      skipSave?: boolean;
    };

    const action = body.action;
    if (action !== "next-map" && action !== "finish-and-reset") {
      return NextResponse.json(
        { error: "Invalid action. Expected 'next-map' or 'finish-and-reset'." },
        { status: 400 }
      );
    }

    const current = getOverlayState();
    let maps: ValorantMap[] = [];
    try {
      const catalog = await getValorantCatalog(false);
      maps = catalog.maps;
    } catch {
      maps = [];
    }

    const activeMapId = current.afterMatchMapId || current.mapId;
    const foundMap = maps.find((m) => m.uuid === activeMapId);
    const activeMapName = foundMap?.displayName ?? "MAP";

    // Archive completed map into SQLite History (skip if completely unplayed 0-0 or skipSave=true)
    let savedRecord: MatchRecord | null = null;
    const hasPlayedData =
      current.leftTeam.matchScore > 0 ||
      current.rightTeam.matchScore > 0 ||
      current.inGame.roundHistory.length > 0;

    if (!body.skipSave && hasPlayedData) {
      savedRecord = saveMatchResult(current, activeMapName, "manual");
    }

    if (action === "next-map") {
      const targetWins = getSeriesTargetWins(current.bestOf);
      const curIdx = Math.max(0, current.mapVeto?.activeMapIndex ?? 0);
      const nextIdx = Math.min(
        Math.max(0, (current.mapVeto?.picks.length ?? current.bestOf) - 1),
        curIdx + 1
      );

      const leftWonMap = current.leftTeam.matchScore > current.rightTeam.matchScore;
      const rightWonMap = current.rightTeam.matchScore > current.leftTeam.matchScore;
      const alreadyCounted =
        current.inGame.seriesMaps?.[curIdx]?.status === "completed";

      const nextLeftSeries = Math.min(
        targetWins,
        current.leftTeam.seriesScore + (!alreadyCounted && leftWonMap ? 1 : 0)
      );
      const nextRightSeries = Math.min(
        targetWins,
        current.rightTeam.seriesScore + (!alreadyCounted && rightWonMap ? 1 : 0)
      );

      const updated = updateOverlayState((curr) => {
        // Record completed score onto seriesMaps[curIdx] BEFORE syncing next activeMapIndex
        const markedSeries = (curr.inGame.seriesMaps ?? []).map((entry, idx) =>
          idx === curIdx
            ? {
                ...entry,
                mapName: activeMapName.toUpperCase(),
                status: "completed" as const,
                leftScore: curr.leftTeam.matchScore,
                rightScore: curr.rightTeam.matchScore,
              }
            : entry
        );

        const baseReset: OverlayState = {
          ...curr,
          afterMatchMapId: null,
          afterMatchMode: "live",
          afterMatchSnapshot: null,
          timer: { ...DEFAULT_TIMER },
          leftTeam: resetTeamForNextMap(curr.leftTeam, nextLeftSeries),
          rightTeam: resetTeamForNextMap(curr.rightTeam, nextRightSeries),
          inGame: {
            ...curr.inGame,
            seriesMaps: markedSeries,
            roundNumber: 1,
            phase: "buy",
            showTabOverview: true,
            spectatedPlayerId: null,
            roundHistory: [],
            leftTimeoutsRemaining: 2,
            rightTimeoutsRemaining: 2,
            activeBanner: null,
            roundTimer: {
              ...DEFAULT_ROUND_TIMER,
              durationSeconds: 30,
              remainingSeconds: 30,
              running: false,
              startedAt: null,
            },
          },
          overlayVisibility: buildExclusiveVisibility(
            curr.overlayVisibility,
            "agentPick",
            true
          ),
        };

        return syncMapVetoToState(
          baseReset,
          {
            ...curr.mapVeto,
            activeMapIndex: nextIdx,
          },
          maps,
          { applySides: true }
        );
      });

      const actor = await getActorFromRequest(request);
      logActivity({
        actor,
        category: "MATCH FLOW",
        action: `Archived Map ${curIdx + 1} (${activeMapName}) & advanced to Map ${nextIdx + 1} Draft Pick`,
        details: `${current.leftTeam.name} ${current.leftTeam.matchScore}–${current.rightTeam.matchScore} ${current.rightTeam.name} • Series ${nextLeftSeries}–${nextRightSeries}`,
        ip: getClientIp(request),
      });

      return NextResponse.json(
        {
          ok: true,
          nextTab: "agent-pick",
          record: savedRecord,
          state: updated,
          matches: listMatchResults(100),
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    // action === "finish-and-reset": Clean fresh match ready from Step 1 (Setup)
    const keepTeams = Boolean(body.keepTeams);
    const updated = updateOverlayState((curr) => {
      const freshVeto = buildEmptyMapVeto(curr.bestOf, "left");
      const freshSeries = freshVeto.picks.map((pick, idx) => ({
        id: `m${idx + 1}`,
        mapName: `MAP ${idx + 1}`,
        status:
          idx === 0
            ? ("current" as const)
            : idx === freshVeto.picks.length - 1 && freshVeto.picks.length > 1
              ? ("decider" as const)
              : ("next" as const),
        pickedBy: pick.pickedBy,
        leftScore: null,
        rightScore: null,
      }));

      return {
        ...curr,
        seriesId: createSeriesId(),
        afterMatchMapId: null,
        afterMatchMode: "live",
        activeMatchId: null,
        afterMatchSnapshot: null,
        mapVeto: freshVeto,
        timer: { ...DEFAULT_TIMER },
        leftTeam: resetTeamForFreshSeries(
          curr.leftTeam,
          "TEAM A",
          "ATK",
          keepTeams
        ),
        rightTeam: resetTeamForFreshSeries(
          curr.rightTeam,
          "TEAM B",
          "DEF",
          keepTeams
        ),
        inGame: {
          ...curr.inGame,
          seriesMaps: freshSeries,
          roundNumber: 1,
          phase: "buy",
          showTabOverview: true,
          spectatedPlayerId: null,
          roundHistory: [],
          leftTimeoutsRemaining: 2,
          rightTimeoutsRemaining: 2,
          activeBanner: null,
          roundTimer: {
            ...DEFAULT_ROUND_TIMER,
            durationSeconds: 30,
            remainingSeconds: 30,
            running: false,
            startedAt: null,
          },
        },
        overlayVisibility: buildExclusiveVisibility(
          curr.overlayVisibility,
          keepTeams ? "mapVeto" : null,
          keepTeams
        ),
      };
    });

    const actor = await getActorFromRequest(request);
    logActivity({
      actor,
      category: "MATCH FLOW",
      action: keepTeams
        ? `Archived match & started Rematch (kept teams)`
        : `Archived match & started Fresh New Match`,
      details: savedRecord
        ? `Saved #${savedRecord.id}: ${savedRecord.leftTeamName} ${savedRecord.leftScore}–${savedRecord.rightScore} ${savedRecord.rightTeamName} (${savedRecord.mapName})`
        : null,
      ip: getClientIp(request),
    });

    return NextResponse.json(
      {
        ok: true,
        nextTab: keepTeams ? "map-veto" : "setup",
        record: savedRecord,
        state: updated,
        matches: listMatchResults(100),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/matches/advance] Failed:", err);
    return NextResponse.json(
      { error: "Failed to advance or reset match flow" },
      { status: 500 }
    );
  }
}
