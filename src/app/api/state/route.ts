import { NextResponse } from "next/server";
import {
  getActiveClientCount,
  getOverlayState,
  updateOverlayState,
} from "@/lib/store";
import { createDefaultState, DEFAULT_THEME } from "@/lib/defaults";
import { logActivity, saveMatchResult } from "@/lib/db";
import { getValorantCatalog } from "@/lib/valorant";
import { isValorantMatchDecided } from "@/lib/valorant-rules";
import {
  getActorFromRequest,
  getClientIp,
  summarizeStateChange,
} from "@/lib/request-meta";
import type { OverlayState } from "@/types/overlay";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    {
      state: getOverlayState(),
      clients: getActiveClientCount(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function PUT(request: Request) {
  try {
    const prev = getOverlayState();
    const prevWon = isValorantMatchDecided(
      prev.leftTeam.matchScore,
      prev.rightTeam.matchScore
    );
    const body = (await request.json()) as Partial<OverlayState>;
    let updated = updateOverlayState((current) => ({
      ...current,
      ...body,
    }));

    // Auto-archive finished match into SQLite DB & sync After Match when winning point is clicked manually!
    const nowWon = isValorantMatchDecided(
      updated.leftTeam.matchScore,
      updated.rightTeam.matchScore
    );
    if (updated.inGame.autoFinalizeMatch && nowWon && !prevWon) {
      let mapName = "MAP";
      try {
        const catalog = await getValorantCatalog(false);
        const found = catalog.maps.find(
          (m) => m.uuid === (updated.afterMatchMapId || updated.mapId)
        );
        if (found) mapName = found.displayName;
      } catch {
        // Fallback map name
      }
      const record = saveMatchResult(updated, mapName, "auto-score");
      updated = updateOverlayState((curr) => ({
        ...curr,
        afterMatchMode: "auto-db",
        activeMatchId: record.id,
        afterMatchSnapshot: record.snapshot,
      }));
    } else if (nowWon && updated.afterMatchSnapshot && body.inGame?.roundHistory) {
      updated = updateOverlayState((curr) => ({
        ...curr,
        afterMatchSnapshot: curr.afterMatchSnapshot
          ? {
              ...curr.afterMatchSnapshot,
              roundHistory: curr.inGame.roundHistory,
            }
          : null,
      }));
    }
    const summary = summarizeStateChange(prev, updated);
    if (summary) {
      const actor = await getActorFromRequest(request);
      logActivity({
        actor,
        category: summary.category,
        action: summary.action,
        details: summary.details,
        ip: getClientIp(request),
      });
    }
    return NextResponse.json(
      { state: updated, clients: getActiveClientCount() },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/state] PUT failed:", err);
    try {
      logActivity({
        actor: "system",
        category: "ERROR",
        action: "State update failed (PUT /api/state)",
        details: err instanceof Error ? err.message : String(err),
        ip: getClientIp(request),
      });
    } catch {
      // Ignore secondary logging failure
    }
    return NextResponse.json(
      { error: "Invalid state payload" },
      { status: 400 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { action?: string };
    const actor = await getActorFromRequest(request);
    const ip = getClientIp(request);

    if (body.action === "reset-demo") {
      const updated = updateOverlayState(createDefaultState());
      logActivity({
        actor,
        category: "SETTINGS",
        action: "Reset broadcast state to Demo Preset",
        ip,
      });
      return NextResponse.json({ state: updated });
    }
    if (body.action === "reset-theme") {
      const updated = updateOverlayState((current) => ({
        ...current,
        theme: { ...DEFAULT_THEME },
      }));
      logActivity({
        actor,
        category: "SETTINGS",
        action: "Reset colors to Default Blue & Red",
        ip,
      });
      return NextResponse.json({ state: updated });
    }
    if (body.action === "clear-picks") {
      const updated = updateOverlayState((current) => ({
        ...current,
        leftTeam: {
          ...current.leftTeam,
          players: current.leftTeam.players.map((p) => ({
            ...p,
            agentId: null,
            pickStatus: "empty",
            lockedAt: null,
          })),
        },
        rightTeam: {
          ...current.rightTeam,
          players: current.rightTeam.players.map((p) => ({
            ...p,
            agentId: null,
            pickStatus: "empty",
            lockedAt: null,
          })),
        },
      }));
      logActivity({
        actor,
        category: "DRAFT PICK",
        action: "Cleared all Agent Picks",
        ip,
      });
      return NextResponse.json({ state: updated });
    }
    if (body.action === "swap-sides") {
      const updated = updateOverlayState((current) => ({
        ...current,
        leftTeam: {
          ...current.leftTeam,
          side: current.leftTeam.side === "ATK" ? "DEF" : "ATK",
        },
        rightTeam: {
          ...current.rightTeam,
          side: current.rightTeam.side === "ATK" ? "DEF" : "ATK",
        },
      }));
      logActivity({
        actor,
        category: "IN-GAME",
        action: `Swapped sides (${updated.leftTeam.side}/${updated.rightTeam.side})`,
        ip,
      });
      return NextResponse.json({ state: updated });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    console.error("[api/state] POST failed:", err);
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
}
