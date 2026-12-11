import { SESSION_COOKIE, verifySignedToken } from "@/lib/auth";
import type { OverlayState } from "@/types/overlay";

export function getClientIp(request: Request): string {
  const cf = request.headers.get("cf-connecting-ip");
  if (cf && cf.trim()) return cf.trim();
  const xff = request.headers.get("x-forwarded-for");
  if (xff && xff.trim()) return xff.split(",")[0].trim();
  const real = request.headers.get("x-real-ip");
  if (real && real.trim()) return real.trim();
  return "127.0.0.1";
}

export function getUserAgent(request: Request): string {
  return (request.headers.get("user-agent") || "Unknown").slice(0, 220);
}

export async function getActorFromRequest(request: Request): Promise<string> {
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  const token = match ? decodeURIComponent(match.slice(SESSION_COOKIE.length + 1)) : undefined;
  const session = await verifySignedToken(token, "admin");
  return session?.subject || "admin";
}

/**
 * Produces a concise, high-signal Activity Log summary when Control Panel updates OverlayState.
 */
export function summarizeStateChange(
  prev: OverlayState,
  next: OverlayState
): { category: string; action: string; details: string | null } | null {
  // 1. Exclusive Master OBS Output switching / OFF / Replay FX
  const visChecks: [
    "mapVeto" | "agentPick" | "inGame" | "afterMatch",
    "mapVetoSeq" | "agentPickSeq" | "inGameSeq" | "afterMatchSeq",
    string,
  ][] = [
    ["mapVeto", "mapVetoSeq", "Map Veto"],
    ["agentPick", "agentPickSeq", "Agent Pick"],
    ["inGame", "inGameSeq", "In-Game HUD"],
    ["afterMatch", "afterMatchSeq", "After Match"],
  ];
  for (const [visKey, , label] of visChecks) {
    if (!prev.overlayVisibility[visKey] && next.overlayVisibility[visKey]) {
      return {
        category: "OVERLAY",
        action: `Switched Master OBS Output to ${label}`,
        details: "All other HUD sources automatically turned OFF",
      };
    }
  }
  const anyPrevOn = visChecks.some(([visKey]) => prev.overlayVisibility[visKey]);
  const anyNextOn = visChecks.some(([visKey]) => next.overlayVisibility[visKey]);
  if (anyPrevOn && !anyNextOn) {
    return {
      category: "OVERLAY",
      action: "Hidden Master OBS Output (All sources OFF)",
      details: null,
    };
  }
  for (const [, seqKey, label] of visChecks) {
    if (prev.overlayVisibility[seqKey] !== next.overlayVisibility[seqKey]) {
      return {
        category: "OVERLAY",
        action: `Replayed ${label} entrance animation`,
        details: null,
      };
    }
  }

  // 2. Score / Side / Phase / Round History changes
  if (
    prev.leftTeam.matchScore !== next.leftTeam.matchScore ||
    prev.rightTeam.matchScore !== next.rightTeam.matchScore
  ) {
    return {
      category: "SCORE",
      action: `Score updated: ${next.leftTeam.name} ${next.leftTeam.matchScore}–${next.rightTeam.matchScore} ${next.rightTeam.name}`,
      details: `Round ${next.inGame.roundNumber} (${next.leftTeam.side}/${next.rightTeam.side})`,
    };
  }

  if (prev.leftTeam.side !== next.leftTeam.side) {
    return {
      category: "IN-GAME",
      action: `Swapped sides: ${next.leftTeam.name} ${next.leftTeam.side} / ${next.rightTeam.name} ${next.rightTeam.side}`,
      details: null,
    };
  }

  if (prev.inGame.phase !== next.inGame.phase) {
    return {
      category: "IN-GAME",
      action: `Switched phase to ${next.inGame.phase.toUpperCase()}`,
      details: `Round ${next.inGame.roundNumber}`,
    };
  }

  if (
    prev.inGame.activeBanner?.triggeredAt !==
      next.inGame.activeBanner?.triggeredAt ||
    prev.inGame.activeBanner?.type !== next.inGame.activeBanner?.type
  ) {
    const b = next.inGame.activeBanner;
    if (!b) {
      return {
        category: "IN-GAME",
        action: "Dismissed In-Game broadcast banner",
        details: null,
      };
    }
    const teamName =
      b.team === "left" ? next.leftTeam.name : next.rightTeam.name;
    const rem =
      b.team === "left"
        ? next.inGame.leftTimeoutsRemaining
        : next.inGame.rightTimeoutsRemaining;
    if (b.type === "timeout") {
      return {
        category: "TIMEOUT",
        action: `Called Tactical Timeout for ${teamName}`,
        details: `${rem}/2 timeouts remaining`,
      };
    }
    return {
      category: "IN-GAME",
      action: `Triggered ${b.type === "ace" ? "ACE" : "ROUND WIN"} banner for ${teamName}`,
      details: `Round ${b.roundNumber ?? next.inGame.roundNumber}`,
    };
  }

  if (
    JSON.stringify(prev.inGame.roundHistory) !==
    JSON.stringify(next.inGame.roundHistory)
  ) {
    return {
      category: "ROUND",
      action: `Edited Round History (${next.inGame.roundHistory.length} rounds)`,
      details: `${next.leftTeam.name} ${next.leftTeam.matchScore}–${next.rightTeam.matchScore} ${next.rightTeam.name}`,
    };
  }

  // 3. Map Veto changes
  if (JSON.stringify(prev.mapVeto) !== JSON.stringify(next.mapVeto)) {
    const bansLocked = next.mapVeto.bans.filter((b) => Boolean(b.mapId)).length;
    const picksLocked = next.mapVeto.picks.filter((p) => Boolean(p.mapId)).length;
    return {
      category: "MAP VETO",
      action: `Updated BO${next.bestOf} Map Veto`,
      details: `Bans ${bansLocked}/${next.mapVeto.bans.length} • Picks ${picksLocked}/${next.mapVeto.picks.length} • Active Map ${next.mapVeto.activeMapIndex + 1}`,
    };
  }

  // 4. Format / Setup changes
  if (prev.bestOf !== next.bestOf) {
    return {
      category: "SETUP",
      action: `Changed series format to BO${next.bestOf}`,
      details: null,
    };
  }

  if (
    prev.leftTeam.name !== next.leftTeam.name ||
    prev.rightTeam.name !== next.rightTeam.name ||
    prev.leftTeam.shortTag !== next.leftTeam.shortTag ||
    prev.rightTeam.shortTag !== next.rightTeam.shortTag
  ) {
    return {
      category: "SETUP",
      action: `Updated team identity: ${next.leftTeam.name} vs ${next.rightTeam.name}`,
      details: null,
    };
  }

  if (
    prev.leftTeam.logoUrl !== next.leftTeam.logoUrl ||
    prev.rightTeam.logoUrl !== next.rightTeam.logoUrl ||
    prev.inGame.eventTitle !== next.inGame.eventTitle ||
    JSON.stringify(prev.inGame.sponsors) !== JSON.stringify(next.inGame.sponsors)
  ) {
    return {
      category: "SETUP",
      action: "Updated team logos, event branding or sponsors",
      details: next.inGame.eventTitle,
    };
  }

  // 5. Draft Pick agent lock/selection
  const prevAgents = [...prev.leftTeam.players, ...prev.rightTeam.players]
    .map((p) => `${p.id}:${p.agentId}:${p.pickStatus}`)
    .join("|");
  const nextAgents = [...next.leftTeam.players, ...next.rightTeam.players]
    .map((p) => `${p.id}:${p.agentId}:${p.pickStatus}`)
    .join("|");
  if (prevAgents !== nextAgents) {
    const lockedCount = [...next.leftTeam.players, ...next.rightTeam.players].filter(
      (p) => p.active !== false && p.pickStatus === "locked"
    ).length;
    return {
      category: "DRAFT PICK",
      action: `Updated Agent Picks (${lockedCount} locked)`,
      details: `${next.leftTeam.name} vs ${next.rightTeam.name}`,
    };
  }

  // 6. Theme / Settings
  if (JSON.stringify(prev.theme) !== JSON.stringify(next.theme)) {
    return {
      category: "SETTINGS",
      action: "Updated broadcast colors or tournament logo",
      details: `Left ${next.theme.teamLeftBar} • Right ${next.theme.teamRightBar}`,
    };
  }

  // 7. Player stats / loadout / objectives updates
  if (
    JSON.stringify(prev.leftTeam.players) !==
      JSON.stringify(next.leftTeam.players) ||
    JSON.stringify(prev.rightTeam.players) !==
      JSON.stringify(next.rightTeam.players) ||
    prev.leftTeam.postPlantWinsOverride !== next.leftTeam.postPlantWinsOverride ||
    prev.leftTeam.defusesOverride !== next.leftTeam.defusesOverride ||
    prev.rightTeam.postPlantWinsOverride !==
      next.rightTeam.postPlantWinsOverride ||
    prev.rightTeam.defusesOverride !== next.rightTeam.defusesOverride
  ) {
    return {
      category: "STATS",
      action: "Updated player K/D/A, loadout or match objectives",
      details: `${next.leftTeam.name} vs ${next.rightTeam.name}`,
    };
  }

  if (prev.afterMatchMode !== next.afterMatchMode) {
    return {
      category: "AFTER MATCH",
      action: `Switched After Match mode to ${next.afterMatchMode === "auto-db" ? "Auto DB" : "Manual Edit"}`,
      details: null,
    };
  }

  return null;
}
