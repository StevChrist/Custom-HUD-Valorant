import { NextResponse } from "next/server";
import { updateOverlayState } from "@/lib/store";
import type { PlayerSlot } from "@/types/overlay";

export const dynamic = "force-dynamic";

interface LobbyPlayerPatch {
  id: string;
  active?: boolean;
  name?: string;
}

interface LobbyTelemetryPayload {
  source?: string;
  statusNote?: string;
  mapId?: string;
  leftSide?: "ATK" | "DEF";
  rightSide?: "ATK" | "DEF";
  leftActiveCount?: number;
  rightActiveCount?: number;
  players?: LobbyPlayerPatch[];
}

function mergeLobbyRoster(
  currentSlots: PlayerSlot[],
  incoming: LobbyPlayerPatch[],
  activeCount?: number
): PlayerSlot[] {
  const byId = new Map<string, LobbyPlayerPatch>();
  for (const p of incoming) {
    if (p && typeof p.id === "string") {
      byId.set(p.id, p);
    }
  }

  return currentSlots.map((slot, idx) => {
    const patch = byId.get(slot.id);
    const trimmed =
      typeof patch?.name === "string" ? patch.name.trim() : "";
    const nextActive =
      typeof patch?.active === "boolean"
        ? patch.active
        : typeof activeCount === "number"
          ? idx < Math.max(1, Math.min(5, activeCount))
          : slot.active;

    return {
      ...slot,
      active: nextActive,
      name: trimmed.length >= 2 ? trimmed : slot.name,
    };
  });
}

/**
 * Full-auto Custom Game Lobby Roster OCR ingestion endpoint.
 * Automatically populates Setup team rosters (L1-L5 ATTACKERS, R1-R5 DEFENDERS),
 * team sides, active player counts, and selected Map directly from the Valorant Custom Lobby!
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as LobbyTelemetryPayload;
    const players = Array.isArray(body.players) ? body.players : [];
    const leftIncoming = players.filter((p) => p?.id?.startsWith("L"));
    const rightIncoming = players.filter((p) => p?.id?.startsWith("R"));

    const updated = updateOverlayState((current) => {
      const nextLeftPlayers =
        leftIncoming.length > 0
          ? mergeLobbyRoster(
              current.leftTeam.players,
              leftIncoming,
              body.leftActiveCount
            )
          : current.leftTeam.players;
      const nextRightPlayers =
        rightIncoming.length > 0
          ? mergeLobbyRoster(
              current.rightTeam.players,
              rightIncoming,
              body.rightActiveCount
            )
          : current.rightTeam.players;

      return {
        ...current,
        mapId:
          typeof body.mapId === "string" && body.mapId.trim().length > 0
            ? body.mapId.trim()
            : current.mapId,
        leftTeam: {
          ...current.leftTeam,
          side: body.leftSide ?? current.leftTeam.side,
          players: nextLeftPlayers,
        },
        rightTeam: {
          ...current.rightTeam,
          side: body.rightSide ?? current.rightTeam.side,
          players: nextRightPlayers,
        },
        inGame: {
          ...current.inGame,
          telemetryConnected: true,
          telemetrySource: body.source || "lobby-auto-vision",
          telemetryNote: body.statusNote || "Custom Lobby Roster Synced",
          telemetryUpdatedAt: Date.now(),
        },
      };
    });

    return NextResponse.json({
      ok: true,
      state: updated,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 400 }
    );
  }
}
