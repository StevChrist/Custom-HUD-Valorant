import { NextResponse } from "next/server";
import { updateOverlayState } from "@/lib/store";
import { getValorantCatalog } from "@/lib/valorant";
import type { PickStatus, PlayerSlot, TeamSide } from "@/types/overlay";

export const dynamic = "force-dynamic";

interface AgentPickPlayerPatch {
  id: string;
  active?: boolean;
  name?: string;
  agentId?: string | null;
  pickStatus?: PickStatus;
}

interface AgentPickTelemetryPayload {
  source?: string;
  statusNote?: string;
  mapName?: string;
  mapId?: string;
  timerSeconds?: number;
  leftSide?: TeamSide;
  rightSide?: TeamSide;
  leftActiveCount?: number;
  rightActiveCount?: number;
  players?: AgentPickPlayerPatch[];
}

function mergePickSlot(
  slot: PlayerSlot,
  patch: AgentPickPlayerPatch | undefined,
  forceActive?: boolean
): PlayerSlot {
  const nextActive =
    typeof patch?.active === "boolean"
      ? patch.active
      : typeof forceActive === "boolean"
        ? forceActive
        : slot.active;

  if (!patch) {
    return { ...slot, active: nextActive };
  }

  const nextAgentId =
    patch.agentId !== undefined ? patch.agentId : slot.agentId;

  const nextStatus: PickStatus =
    patch.pickStatus === "empty" ||
    patch.pickStatus === "picking" ||
    patch.pickStatus === "locked"
      ? patch.pickStatus
      : nextAgentId
        ? slot.pickStatus === "empty"
          ? "picking"
          : slot.pickStatus
        : "empty";

  // Trigger lock-in broadcast FX strictly on NEW lock transition (not every poll frame!)
  const freshlyLocked =
    nextStatus === "locked" &&
    (slot.pickStatus !== "locked" || slot.agentId !== nextAgentId);

  return {
    ...slot,
    active: nextActive,
    name:
      typeof patch.name === "string" && patch.name.trim().length > 0
        ? patch.name.trim()
        : slot.name,
    agentId: nextAgentId,
    pickStatus: nextAgentId ? nextStatus : "empty",
    lockedAt:
      nextStatus === "locked"
        ? freshlyLocked
          ? Date.now()
          : slot.lockedAt ?? Date.now()
        : null,
  };
}

/**
 * Full-Auto Agent Pick telemetry endpoint fed by vision-reader/feeder.py.
 * Live-updates hovering agents ("picking"), fires broadcast lock animations on
 * newly locked agents ("locked"), syncs map name, and locks timer strictly <= 60s.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as AgentPickTelemetryPayload;
    const patchMap = new Map<string, AgentPickPlayerPatch>();
    for (const p of body.players ?? []) {
      if (p && typeof p.id === "string") {
        patchMap.set(p.id, p);
      }
    }

    let resolvedMapId = body.mapId;
    if (!resolvedMapId && body.mapName) {
      try {
        const catalog = await getValorantCatalog(false);
        const target = body.mapName.trim().toLowerCase();
        const found = catalog.maps.find(
          (m) => m.displayName.toLowerCase() === target
        );
        if (found) resolvedMapId = found.uuid;
      } catch {
        // Keep current map
      }
    }

    const updated = updateOverlayState((current) => {
      const clampedTimer =
        typeof body.timerSeconds === "number" && Number.isFinite(body.timerSeconds)
          ? Math.max(0, Math.min(60, Math.trunc(body.timerSeconds)))
          : null;

      return {
        ...current,
        mapId: resolvedMapId ?? current.mapId,
        timer:
          clampedTimer !== null
            ? {
                ...current.timer,
                enabled: true,
                durationSeconds: Math.min(
                  60,
                  Math.max(current.timer.durationSeconds, clampedTimer || 60)
                ),
                remainingSeconds: clampedTimer,
                running: clampedTimer > 0,
                startedAt: clampedTimer > 0 ? Date.now() : null,
              }
            : current.timer,
        leftTeam: {
          ...current.leftTeam,
          side: body.leftSide ?? current.leftTeam.side,
          players: current.leftTeam.players.map((p, idx) =>
            mergePickSlot(
              p,
              patchMap.get(p.id),
              typeof body.leftActiveCount === "number"
                ? idx < Math.max(1, Math.min(5, body.leftActiveCount))
                : undefined
            )
          ),
        },
        rightTeam: {
          ...current.rightTeam,
          side: body.rightSide ?? current.rightTeam.side,
          players: current.rightTeam.players.map((p, idx) =>
            mergePickSlot(
              p,
              patchMap.get(p.id),
              typeof body.rightActiveCount === "number"
                ? idx < Math.max(1, Math.min(5, body.rightActiveCount))
                : undefined
            )
          ),
        },
        inGame: {
          ...current.inGame,
          visionConnectedAt: Date.now(),
          visionSource: body.source ?? "agent-pick-vision",
          visionStatusNote: body.statusNote ?? current.inGame.visionStatusNote,
        },
      };
    });

    return NextResponse.json(
      { ok: true, revision: updated.revision },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/agent-pick/telemetry] Failed:", err);
    return NextResponse.json(
      { error: "Invalid agent pick telemetry payload" },
      { status: 400 }
    );
  }
}
