import { NextResponse } from "next/server";
import { getMatchResultById, logActivity } from "@/lib/db";
import { updateOverlayState } from "@/lib/store";
import { buildEmptyMapVeto, createSeriesId } from "@/lib/map-veto";
import { buildExclusiveVisibility } from "@/lib/overlay-visibility";
import { getActorFromRequest, getClientIp } from "@/lib/request-meta";

export const dynamic = "force-dynamic";

/**
 * Full Game Rollback: restores Map Veto, Draft Pick (all player Agents & names),
 * In-Game HUD (scores, sides, roundHistory, weapons, K/D/A), and After Match
 * back to the exact archived game snapshot selected from Match History!
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return NextResponse.json({ error: "Invalid match ID" }, { status: 400 });
  }

  const record = getMatchResultById(numericId);
  if (!record) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }

  const snap = record.snapshot;
  const mapIndex = Math.max(0, (snap.mapNumber ?? 1) - 1);

  const restored = updateOverlayState((curr) => {
    const fallbackVeto = buildEmptyMapVeto(snap.bestOf, "left");
    const targetPickIdx = Math.min(fallbackVeto.picks.length - 1, mapIndex);
    fallbackVeto.picks[targetPickIdx] = {
      ...fallbackVeto.picks[targetPickIdx],
      mapId: snap.mapId,
      defTeam: snap.leftTeam.side === "DEF" ? "left" : "right",
    };
    fallbackVeto.activeMapIndex = targetPickIdx;

    const nextMapVeto = snap.mapVeto
      ? {
          firstTurn: snap.mapVeto.firstTurn,
          bans: snap.mapVeto.bans.map((b) => ({ ...b })),
          picks: snap.mapVeto.picks.map((p) => ({ ...p })),
          activeMapIndex: Math.min(
            Math.max(0, snap.mapVeto.picks.length - 1),
            snap.mapVeto.activeMapIndex ?? targetPickIdx
          ),
        }
      : fallbackVeto;

    const nextSeriesMaps =
      snap.seriesMaps && snap.seriesMaps.length > 0
        ? snap.seriesMaps.map((m) => ({ ...m }))
        : nextMapVeto.picks.map((p, idx) => ({
            id: `m${idx + 1}`,
            mapName:
              idx === nextMapVeto.activeMapIndex
                ? snap.mapName.toUpperCase()
                : `MAP ${idx + 1}`,
            status:
              idx === nextMapVeto.activeMapIndex
                ? ("current" as const)
                : idx === nextMapVeto.picks.length - 1 &&
                    nextMapVeto.picks.length > 1
                  ? ("decider" as const)
                  : ("next" as const),
            pickedBy: p.pickedBy,
            leftScore: null,
            rightScore: null,
          }));

    const lockRestoredPlayers = (
      players: typeof snap.leftTeam.players
    ) =>
      players.map((p) => ({
        ...p,
        pickStatus: p.agentId ? ("locked" as const) : ("empty" as const),
      }));

    return {
      ...curr,
      seriesId: snap.seriesId || createSeriesId(),
      bestOf: snap.bestOf,
      mapId: snap.mapId,
      afterMatchMapId: null,
      autoSortAfterMatch: snap.autoSortAfterMatch,
      afterMatchMode: "auto-db",
      activeMatchId: record.id,
      afterMatchSnapshot: snap,
      mapVeto: nextMapVeto,
      leftTeam: {
        ...snap.leftTeam,
        players: lockRestoredPlayers(snap.leftTeam.players),
      },
      rightTeam: {
        ...snap.rightTeam,
        players: lockRestoredPlayers(snap.rightTeam.players),
      },
      inGame: {
        ...curr.inGame,
        eventTitle: snap.eventTitle || curr.inGame.eventTitle,
        seriesMaps: nextSeriesMaps,
        roundHistory: (snap.roundHistory ?? []).map((r) => ({ ...r })),
        roundNumber: Math.max(
          1,
          snap.leftTeam.matchScore + snap.rightTeam.matchScore + 1
        ),
      },
      overlayVisibility: buildExclusiveVisibility(
        curr.overlayVisibility,
        "afterMatch",
        true
      ),
    };
  });

  const actor = await getActorFromRequest(request);
  logActivity({
    actor,
    category: "ROLLBACK",
    action: `Full rollback to Match #${record.id} (${record.leftTeamName} ${record.leftScore}–${record.rightScore} ${record.rightTeamName})`,
    details: `${record.mapName} (BO${record.bestOf}) — restored Map Veto, Draft Pick, In-Game HUD & After Match`,
    ip: getClientIp(request),
  });

  return NextResponse.json(
    { ok: true, record, state: restored },
    { headers: { "Cache-Control": "no-store" } }
  );
}
