import { NextResponse } from "next/server";
import { getOverlayState, updateOverlayState } from "@/lib/store";
import { logActivity, saveMatchResult } from "@/lib/db";
import { getValorantCatalog } from "@/lib/valorant";
import { getLiveRemainingSeconds } from "@/lib/timer";
import { getClientIp } from "@/lib/request-meta";
import {
  clampValorantScores,
  isValorantMatchDecided,
  shouldSwapSidesForScoreChange,
} from "@/lib/valorant-rules";
import { mergeOcrRoundHistory } from "@/lib/round-sync";
import { getActiveOverlaySource } from "@/lib/overlay-visibility";
import type {
  BroadcastBannerState,
  InGamePhase,
  PlayerSlot,
  RoundHistoryEntry,
  RoundWinType,
} from "@/types/overlay";

export const dynamic = "force-dynamic";

interface TelemetryKillEvent {
  eventId: string;
  roundNumber?: number;
  killerName?: string;
  victimName?: string;
  killerAgentId?: string | null;
  victimAgentId?: string | null;
  weaponId?: string | null;
  killerColor?: "red" | "teal";
  victimColor?: "red" | "teal";
}

interface KillfeedLedger {
  roundKey: string;
  processedIds: Map<string, number>;
  recentPairs: Map<string, number>;
  roundKills: Record<string, number>;
  firstBloodAwarded: boolean;
}

const globalForKillfeed = globalThis as unknown as {
  __valorantKillfeedLedger?: KillfeedLedger;
};

function getKillfeedLedger(): KillfeedLedger {
  if (!globalForKillfeed.__valorantKillfeedLedger) {
    globalForKillfeed.__valorantKillfeedLedger = {
      roundKey: "",
      processedIds: new Map(),
      recentPairs: new Map(),
      roundKills: {},
      firstBloodAwarded: false,
    };
  }
  return globalForKillfeed.__valorantKillfeedLedger;
}

function normalizeIgn(raw: string | undefined | null): string {
  return (raw ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Visual OCR lookalike fold (5->s, 0->o, 1->i) for low-res compressed streams */
function ocrFold(raw: string): string {
  return raw.replace(/5/g, "s").replace(/0/g, "o").replace(/1/g, "i");
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let diffs = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
    } else {
      diffs += 1;
      if (diffs > 1) return false;
      if (a.length > b.length) i += 1;
      else if (b.length > a.length) j += 1;
      else {
        i += 1;
        j += 1;
      }
    }
  }
  if (i < a.length || j < b.length) diffs += 1;
  return diffs <= 1;
}

interface MatchedRosterPlayer {
  side: "left" | "right";
  playerId: string;
}

function matchKillfeedPlayer(
  leftPlayers: PlayerSlot[],
  rightPlayers: PlayerSlot[],
  rawName: string | undefined,
  agentId: string | null | undefined,
  excludeId?: string
): MatchedRosterPlayer | null {
  const candidates: {
    side: "left" | "right";
    p: PlayerSlot;
    norm: string;
    folded: string;
    tokens: string[];
  }[] = [];
  for (const [side, list] of [
    ["left", leftPlayers] as const,
    ["right", rightPlayers] as const,
  ]) {
    for (const p of list) {
      if (p.active === false || p.id === excludeId) continue;
      const norm = normalizeIgn(p.name);
      const tokens = (p.name || "")
        .split(/\s+/)
        .map((t) => normalizeIgn(t))
        .filter((t) => t.length >= 2);
      candidates.push({ side, p, norm, folded: ocrFold(norm), tokens });
    }
  }

  const rawNorm = normalizeIgn(rawName);
  const rawFolded = ocrFold(rawNorm);
  const rawTokens = (rawName || "")
    .split(/\s+/)
    .map((t) => normalizeIgn(t))
    .filter((t) => t.length >= 2);

  if (rawNorm.length >= 2) {
    // 1. Exact full IGN match (or OCR lookalike fold match)
    for (const c of candidates) {
      if (c.norm && (c.norm === rawNorm || c.folded === rawFolded)) {
        return { side: c.side, playerId: c.p.id };
      }
    }
    // 2. Clan-tag stripped suffix/token match (handles "T1TenZ" / "T1 TenZ" -> "TenZ", "G25ato" -> "Sato")
    for (const c of candidates) {
      if (c.norm.length >= 3 && (rawTokens.includes(c.norm) || rawFolded.endsWith(c.folded))) {
        return { side: c.side, playerId: c.p.id };
      }
      if (rawNorm.length >= 3 && (c.tokens.includes(rawNorm) || c.folded.endsWith(rawFolded))) {
        return { side: c.side, playerId: c.p.id };
      }
      const rawLast = rawTokens[rawTokens.length - 1];
      const candLast = c.tokens[c.tokens.length - 1];
      if (
        rawLast &&
        candLast &&
        rawLast.length >= 3 &&
        (rawLast === candLast || ocrFold(rawLast) === ocrFold(candLast))
      ) {
        return { side: c.side, playerId: c.p.id };
      }
    }
    // 3. 1-character OCR typo tolerance (e.g. "Tonz" vs "TenZ") or substring match
    for (const c of candidates) {
      if (c.norm.length >= 4 && rawNorm.length >= 4) {
        if (
          rawFolded.includes(c.folded) ||
          c.folded.includes(rawFolded) ||
          editDistanceAtMostOne(rawFolded, c.folded)
        ) {
          return { side: c.side, playerId: c.p.id };
        }
        // Suffix edit-distance 1 when clan tag was glued without space (e.g. "Y1Tonz" vs "TenZ")
        if (
          rawFolded.length > c.folded.length &&
          editDistanceAtMostOne(rawFolded.slice(-c.folded.length), c.folded)
        ) {
          return { side: c.side, playerId: c.p.id };
        }
      }
      const rawLast = rawTokens[rawTokens.length - 1];
      const candLast = c.tokens[c.tokens.length - 1];
      if (
        rawLast &&
        candLast &&
        rawLast.length >= 4 &&
        candLast.length >= 4 &&
        editDistanceAtMostOne(ocrFold(rawLast), ocrFold(candLast))
      ) {
        return { side: c.side, playerId: c.p.id };
      }
    }
  }

  // 4. Fallback: unique agentId match (only when IGN failed OCR completely)
  if (agentId) {
    const agentMatches = candidates.filter((c) => c.p.agentId === agentId);
    if (agentMatches.length === 1) {
      return { side: agentMatches[0].side, playerId: agentMatches[0].p.id };
    }
  }

  return null;
}

interface TelemetryPlayerPatch {
  id: string;
  active?: boolean;
  alive?: boolean;
  name?: string;
  agentId?: string | null;
  armor?: number;
  credits?: number;
  spent?: number;
  kills?: number;
  deaths?: number;
  assists?: number;
  acs?: number;
  firstKills?: number;
  ultReady?: boolean;
  ultPoints?: number;
  ultMax?: number;
  weaponId?: string | null;
  hasSpike?: boolean;
}

interface TelemetryPayload {
  source?: string;
  statusNote?: string;
  phase?: InGamePhase;
  showTabOverview?: boolean;
  roundNumber?: number;
  roundTimerSeconds?: number;
  roundTimerDuration?: number;
  timerPaused?: boolean;
  leftScore?: number;
  rightScore?: number;
  leftSide?: "ATK" | "DEF";
  rightSide?: "ATK" | "DEF";
  leftActiveCount?: number;
  rightActiveCount?: number;
  spikePlanted?: boolean;
  matchEnded?: boolean;
  roundHistory?: RoundHistoryEntry[];
  players?: TelemetryPlayerPatch[];
  killEvents?: TelemetryKillEvent[];
}

function sanitizeTelemetryRoundHistory(
  raw: RoundHistoryEntry[] | undefined
): RoundHistoryEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const validWinTypes = new Set<RoundWinType>([
    "elim",
    "detonated",
    "defused",
    "time",
  ]);
  const byRound = new Map<number, RoundHistoryEntry>();
  for (const item of raw) {
    if (!item || typeof item.roundNumber !== "number") continue;
    const rNum = Math.trunc(item.roundNumber);
    if (rNum < 1 || rNum > 99) continue;
    if (item.winner !== "left" && item.winner !== "right") continue;
    const wt: RoundWinType = validWinTypes.has(item.winType)
      ? item.winType
      : "elim";
    const spikePlantedBy =
      item.spikePlantedBy === "left" || item.spikePlantedBy === "right"
        ? item.spikePlantedBy
        : wt === "detonated"
          ? item.winner
          : wt === "defused"
            ? item.winner === "left"
              ? "right"
              : "left"
            : null;
    byRound.set(rNum, {
      roundNumber: rNum,
      winner: item.winner,
      winType: wt,
      spikePlantedBy,
    });
  }
  return Array.from(byRound.values()).sort(
    (a, b) => a.roundNumber - b.roundNumber
  );
}

function isStandardMatchWin(left: number, right: number): boolean {
  return isValorantMatchDecided(left, right);
}

function mergePlayer(
  slot: PlayerSlot,
  patch: TelemetryPlayerPatch | undefined,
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

  // When a player is DEAD on TAB, their portrait is darkened/desaturated — preserve their locked alive agentId!
  const nextAgentId =
    patch.agentId !== undefined && patch.agentId !== null
      ? patch.alive === false && slot.agentId
        ? slot.agentId
        : patch.agentId
      : slot.agentId;

  const nextUltMax =
    typeof patch.ultMax === "number"
      ? Math.max(5, Math.min(10, Math.trunc(patch.ultMax)))
      : slot.ultMax;

  // Prefer cleaner/longer non-empty OCR name, never overwrite a good name with a 1-2 char glitch
  const incomingName =
    typeof patch.name === "string" ? patch.name.trim() : "";
  const isDefaultSlotName =
    !slot.name ||
    /^player\s*\d+$/i.test(slot.name.trim()) ||
    /^[lr]\d+$/i.test(slot.name.trim());
  const nextName =
    incomingName.length >= 2
      ? isDefaultSlotName || incomingName.length >= slot.name.trim().length - 2
        ? incomingName
        : slot.name
      : slot.name;

  return {
    ...slot,
    active: nextActive,
    name: nextName,
    agentId: nextAgentId,
    pickStatus: nextAgentId ? "locked" : slot.pickStatus,
    alive: typeof patch.alive === "boolean" ? patch.alive : slot.alive,
    hp: typeof patch.alive === "boolean" ? (patch.alive ? 100 : 0) : slot.hp,
    armor:
      typeof patch.armor === "number"
        ? Math.max(0, Math.min(50, Math.trunc(patch.armor)))
        : slot.armor,
    credits:
      typeof patch.credits === "number"
        ? Math.max(0, Math.min(9000, Math.trunc(patch.credits)))
        : slot.credits,
    spent:
      typeof patch.spent === "number"
        ? Math.max(0, Math.min(9000, Math.trunc(patch.spent)))
        : slot.spent,
    kills:
      typeof patch.kills === "number"
        ? Math.max(0, Math.trunc(patch.kills))
        : slot.kills,
    deaths:
      typeof patch.deaths === "number"
        ? Math.max(0, Math.trunc(patch.deaths))
        : slot.deaths,
    assists:
      typeof patch.assists === "number"
        ? Math.max(0, Math.trunc(patch.assists))
        : slot.assists,
    acs:
      typeof patch.acs === "number"
        ? Math.max(0, Math.trunc(patch.acs))
        : slot.acs,
    firstKills:
      typeof patch.firstKills === "number"
        ? Math.max(0, Math.trunc(patch.firstKills))
        : slot.firstKills,
    ultMax: nextUltMax,
    ultPoints:
      typeof patch.ultReady === "boolean"
        ? patch.ultReady
          ? nextUltMax
          : typeof patch.ultPoints === "number"
            ? Math.max(0, Math.min(nextUltMax, Math.trunc(patch.ultPoints)))
            : Math.min(slot.ultPoints, Math.max(0, nextUltMax - 1))
        : typeof patch.ultPoints === "number"
          ? Math.max(0, Math.min(nextUltMax, Math.trunc(patch.ultPoints)))
          : slot.ultPoints,
    weaponId: patch.weaponId !== undefined ? patch.weaponId : slot.weaponId,
    hasSpike:
      typeof patch.hasSpike === "boolean" ? patch.hasSpike : slot.hasSpike,
  };
}

/**
 * Stabilizes incoming TAB scoreboard patches against Valorant's mid-match row re-sorting by kills/ACS.
 * Matches incoming rows to existing team slots by:
 *   1. Exact / fuzzy IGN match (immune to minor OCR typos like "ViJiEiCable" vs "Vi Ji Ei Cable")
 *   2. Unique agentId match on the same team (handles non-Latin IGNs like Katakana cleanly!)
 *   3. Unclaimed positional slot (for fresh matches / initial roster lock)
 * Guarantees players stay in fixed broadcast cards (like VCT) and NEVER produce duplicate names!
 */
function alignTeamPatchesToSlots(
  currentSlots: PlayerSlot[],
  incomingPatches: TelemetryPlayerPatch[]
): Map<string, TelemetryPlayerPatch> {
  const assigned = new Map<string, TelemetryPlayerPatch>();
  if (incomingPatches.length === 0) return assigned;

  const hasEstablishedRoster = currentSlots.some(
    (s) =>
      (s.name && !/^player\s*\d+$/i.test(s.name.trim()) && !/^[lr]\d+$/i.test(s.name.trim())) ||
      Boolean(s.agentId)
  );
  if (!hasEstablishedRoster) {
    for (const p of incomingPatches) {
      assigned.set(p.id, p);
    }
    return assigned;
  }

  const usedSlotIds = new Set<string>();
  const remaining: TelemetryPlayerPatch[] = [];

  const isSimilarName = (aRaw: string | undefined, bRaw: string | undefined): boolean => {
    const a = ocrFold(normalizeIgn(aRaw));
    const b = ocrFold(normalizeIgn(bRaw));
    if (a.length < 2 || b.length < 2) return false;
    if (a === b) return true;
    if (a.length >= 4 && b.length >= 4) {
      if (a.includes(b) || b.includes(a) || editDistanceAtMostOne(a, b)) return true;
      // Handle 2-char OCR noise on long IGNs (e.g. "RylaiCrestfall" vs "RyiaiCrestall")
      if (a.length >= 7 && b.length >= 7 && a.slice(0, 4) === b.slice(0, 4)) return true;
      if (a.length >= 6 && b.length >= 6 && a.slice(-4) === b.slice(-4)) return true;
    }
    return false;
  };

  // Pass 1: Match by IGN name first (strongest identity across alive & dead rows!)
  for (const patch of incomingPatches) {
    if (patch.active === false) {
      remaining.push(patch);
      continue;
    }
    if (patch.name && patch.name.trim().length >= 2) {
      const match = currentSlots.find(
        (s) => !usedSlotIds.has(s.id) && isSimilarName(s.name, patch.name)
      );
      if (match) {
        usedSlotIds.add(match.id);
        assigned.set(match.id, patch);
        continue;
      }
    }
    remaining.push(patch);
  }

  // Pass 2: Match remaining patches by unique agentId (locks Katakana / unreadable IGNs!)
  const stillRemaining: TelemetryPlayerPatch[] = [];
  for (const patch of remaining) {
    if (patch.active !== false && patch.agentId) {
      const match = currentSlots.find(
        (s) => !usedSlotIds.has(s.id) && s.agentId === patch.agentId
      );
      if (match) {
        usedSlotIds.add(match.id);
        assigned.set(match.id, patch);
        continue;
      }
    }
    stillRemaining.push(patch);
  }

  // Pass 3: Assign remaining patches to unclaimed slots (preferring original positional ID if free)
  for (const patch of stillRemaining) {
    if (!usedSlotIds.has(patch.id) && currentSlots.some((s) => s.id === patch.id)) {
      usedSlotIds.add(patch.id);
      assigned.set(patch.id, patch);
    } else {
      const fallback = currentSlots.find((s) => !usedSlotIds.has(s.id));
      if (fallback) {
        usedSlotIds.add(fallback.id);
        assigned.set(fallback.id, patch);
      }
    }
  }

  return assigned;
}

/**
 * Full-auto telemetry ingestion endpoint for the Vanguard-safe Vision Engine.
 * Supports dynamic 1v1–5v5 active roster detection, agent auto-matching,
 * weapon/HP/KDA/ACS updates, and automatic SQLite match archival on Match End.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as TelemetryPayload;

    const prev = getOverlayState();
    const prevWon = isStandardMatchWin(
      prev.leftTeam.matchScore,
      prev.rightTeam.matchScore
    );

    let updated = updateOverlayState((current) => {
      const nextPhase: InGamePhase = body.spikePlanted
        ? "spike"
        : body.phase ?? current.inGame.phase;

      const spikeJustPlanted =
        nextPhase === "spike" && current.inGame.phase !== "spike";

      const rawLeftScore =
        typeof body.leftScore === "number"
          ? Math.max(0, Math.trunc(body.leftScore))
          : current.leftTeam.matchScore;
      const rawRightScore =
        typeof body.rightScore === "number"
          ? Math.max(0, Math.trunc(body.rightScore))
          : current.rightTeam.matchScore;

      // Protect freshly clicked manual WIN / +1 score from 1-5s stale in-game top-bar OCR lag:
      // if incoming score total is exactly 1 behind our manual score within 12s, keep the manual score!
      const nowMs = Date.now();
      const currentTotalScore =
        current.leftTeam.matchScore + current.rightTeam.matchScore;
      const incomingTotalScore = rawLeftScore + rawRightScore;
      const withinManualGrace =
        typeof current.inGame.lastManualWinAt === "number" &&
        nowMs - current.inGame.lastManualWinAt < 12000 &&
        current.inGame.lastManualWinTotal === currentTotalScore;
      const isStaleLaggingScore =
        withinManualGrace &&
        incomingTotalScore > 0 &&
        incomingTotalScore === currentTotalScore - 1;

      const { left: nextLeftScore, right: nextRightScore } =
        isStaleLaggingScore
          ? {
              left: current.leftTeam.matchScore,
              right: current.rightTeam.matchScore,
            }
          : clampValorantScores(rawLeftScore, rawRightScore);

      const parsedHistory = sanitizeTelemetryRoundHistory(body.roundHistory);
      let nextRoundHistory =
        parsedHistory !== null
          ? mergeOcrRoundHistory(
              current.inGame.roundHistory,
              parsedHistory,
              Math.max(nextLeftScore + nextRightScore, parsedHistory.length)
            )
          : current.inGame.roundHistory;

      // Auto-sync Round History when live top-HUD OCR detects a score increment (even without TAB open!)
      if (
        parsedHistory === null &&
        (nextLeftScore !== current.leftTeam.matchScore ||
          nextRightScore !== current.rightTeam.matchScore)
      ) {
        if (nextLeftScore === 0 && nextRightScore === 0) {
          nextRoundHistory = [];
        } else {
          const hist = [...current.inGame.roundHistory].sort(
            (a, b) => a.roundNumber - b.roundNumber
          );
          const leftDelta = nextLeftScore - current.leftTeam.matchScore;
          const rightDelta = nextRightScore - current.rightTeam.matchScore;
          const wasSpike = current.inGame.phase === "spike";
          const timerExpired =
            !wasSpike &&
            current.inGame.phase === "combat" &&
            current.inGame.roundTimer.remainingSeconds <= 1;
          const planterSide: "left" | "right" | null = wasSpike
            ? current.leftTeam.side === "ATK"
              ? "left"
              : "right"
            : null;
          let nextIdx =
            hist.reduce((mx, item) => Math.max(mx, item.roundNumber), 0) + 1;

          if (leftDelta > 0) {
            const wt: RoundWinType = wasSpike
              ? current.leftTeam.side === "ATK"
                ? "detonated"
                : "defused"
              : timerExpired && current.leftTeam.side === "DEF"
                ? "time"
                : "elim";
            for (let i = 0; i < leftDelta; i += 1) {
              hist.push({
                roundNumber: nextIdx++,
                winner: "left",
                winType: wt,
                spikePlantedBy: planterSide,
              });
            }
          }
          if (rightDelta > 0) {
            const wt: RoundWinType = wasSpike
              ? current.rightTeam.side === "ATK"
                ? "detonated"
                : "defused"
              : timerExpired && current.rightTeam.side === "DEF"
                ? "time"
                : "elim";
            for (let i = 0; i < rightDelta; i += 1) {
              hist.push({
                roundNumber: nextIdx++,
                winner: "right",
                winType: wt,
                spikePlantedBy: planterSide,
              });
            }
          }
          nextRoundHistory = hist;
        }
      }

      // Automatic VCT Halftime (R12->R13) & Overtime (every round from 12-12+) side swap
      // when telemetry doesn't already send explicit leftSide/rightSide!
      const autoSwap =
        !body.leftSide &&
        !body.rightSide &&
        shouldSwapSidesForScoreChange(
          current.leftTeam.matchScore,
          current.rightTeam.matchScore,
          nextLeftScore,
          nextRightScore
        );
      const nextLeftSide =
        body.leftSide ??
        (autoSwap
          ? current.leftTeam.side === "ATK"
            ? "DEF"
            : "ATK"
          : current.leftTeam.side);
      const nextRightSide =
        body.rightSide ??
        (autoSwap
          ? current.rightTeam.side === "ATK"
            ? "DEF"
            : "ATK"
          : current.rightTeam.side);

      const nextRoundNumber =
        typeof body.roundNumber === "number"
          ? isStaleLaggingScore
            ? Math.max(current.inGame.roundNumber, Math.trunc(body.roundNumber))
            : Math.max(1, Math.trunc(body.roundNumber))
          : current.inGame.roundNumber;

      const scoreAdvanced =
        nextLeftScore > current.leftTeam.matchScore ||
        nextRightScore > current.rightTeam.matchScore;
      const enteredBuyPhase =
        nextPhase === "buy" && current.inGame.phase !== "buy";
      const hasTabPlayers = (body.players?.length ?? 0) > 0;
      const shouldAutoRevive =
        !hasTabPlayers && (enteredBuyPhase || scoreAdvanced);

      const leftIncoming = (body.players ?? []).filter((p) => p?.id?.startsWith("L"));
      const rightIncoming = (body.players ?? []).filter((p) => p?.id?.startsWith("R"));
      const leftAligned = alignTeamPatchesToSlots(current.leftTeam.players, leftIncoming);
      const rightAligned = alignTeamPatchesToSlots(current.rightTeam.players, rightIncoming);

      let nextLeftPlayers = current.leftTeam.players.map((p, idx) => {
        const merged = mergePlayer(
          p,
          leftAligned.get(p.id),
          typeof body.leftActiveCount === "number"
            ? idx < Math.max(1, Math.min(5, body.leftActiveCount))
            : undefined
        );
        return shouldAutoRevive ? { ...merged, alive: true, hp: 100 } : merged;
      });
      let nextRightPlayers = current.rightTeam.players.map((p, idx) => {
        const merged = mergePlayer(
          p,
          rightAligned.get(p.id),
          typeof body.rightActiveCount === "number"
            ? idx < Math.max(1, Math.min(5, body.rightActiveCount))
            : undefined
        );
        return shouldAutoRevive ? { ...merged, alive: true, hp: 100 } : merged;
      });

      // Apply live Top-Right Killfeed OCR events (K/D, Alive/Dead, First Kill, Weapon, Auto-ACE!)
      const nextShowTabOverview =
        typeof body.showTabOverview === "boolean"
          ? body.showTabOverview
          : current.inGame.showTabOverview;
      const isInGameLiveActive =
        getActiveOverlaySource(current.overlayVisibility) === "inGame" &&
        nextPhase !== "buy" &&
        !nextShowTabOverview;
      let nextActiveBanner: BroadcastBannerState | null = isInGameLiveActive
        ? (current.inGame.activeBanner ?? null)
        : null;
      const ledger = getKillfeedLedger();
      const roundKey = `${nextLeftScore}-${nextRightScore}-${nextRoundNumber}`;
      if (ledger.roundKey !== roundKey || enteredBuyPhase) {
        ledger.roundKey = roundKey;
        ledger.roundKills = {};
        ledger.firstBloodAwarded = false;
      }

      if (Array.isArray(body.killEvents) && body.killEvents.length > 0) {
        const nowTs = Date.now();
        // Prune stale deduplication keys (> 30s)
        for (const [k, ts] of ledger.processedIds.entries()) {
          if (nowTs - ts > 30000) ledger.processedIds.delete(k);
        }
        for (const [k, ts] of ledger.recentPairs.entries()) {
          if (nowTs - ts > 14000) ledger.recentPairs.delete(k);
        }

        for (const ev of body.killEvents) {
          if (!ev || typeof ev.eventId !== "string") continue;
          if (ledger.processedIds.has(ev.eventId)) continue;

          const killerMatch = matchKillfeedPlayer(
            nextLeftPlayers,
            nextRightPlayers,
            ev.killerName,
            ev.killerAgentId
          );
          const victimMatch = matchKillfeedPlayer(
            nextLeftPlayers,
            nextRightPlayers,
            ev.victimName,
            ev.victimAgentId,
            killerMatch?.playerId
          );

          if (!killerMatch && !victimMatch) continue;

          const pairKey = `${roundKey}:${killerMatch?.playerId ?? ev.killerName ?? "?"}->${victimMatch?.playerId ?? ev.victimName ?? "?"}`;
          if (ledger.recentPairs.has(pairKey)) {
            ledger.processedIds.set(ev.eventId, nowTs);
            continue;
          }

          ledger.processedIds.set(ev.eventId, nowTs);
          ledger.recentPairs.set(pairKey, nowTs);

          if (killerMatch) {
            const isFirstBlood = !ledger.firstBloodAwarded;
            ledger.firstBloodAwarded = true;
            const newRoundKills = (ledger.roundKills[killerMatch.playerId] ?? 0) + 1;
            ledger.roundKills[killerMatch.playerId] = newRoundKills;

            const applyKiller = (list: PlayerSlot[]) =>
              list.map((p) =>
                p.id === killerMatch.playerId
                  ? {
                      ...p,
                      kills: p.kills + 1,
                      firstKills: isFirstBlood ? p.firstKills + 1 : p.firstKills,
                      alive: true,
                      hp: Math.max(p.hp, 1),
                      weaponId: ev.weaponId ? ev.weaponId : p.weaponId,
                    }
                  : p
              );

            if (killerMatch.side === "left") {
              nextLeftPlayers = applyKiller(nextLeftPlayers);
            } else {
              nextRightPlayers = applyKiller(nextRightPlayers);
            }

            // Auto-trigger ACE overlay banner only when In-Game Live is active!
            if (newRoundKills === 5 && isInGameLiveActive) {
              nextActiveBanner = {
                type: "ace",
                team: killerMatch.side,
                side:
                  killerMatch.side === "left" ? nextLeftSide : nextRightSide,
                triggeredAt: nowTs,
                durationMs: 5500,
                roundNumber: nextRoundNumber,
              };
            }
          }

          if (victimMatch) {
            const applyVictim = (list: PlayerSlot[]) =>
              list.map((p) =>
                p.id === victimMatch.playerId
                  ? {
                      ...p,
                      deaths: p.deaths + 1,
                      alive: false,
                      hp: 0,
                      hasSpike: false,
                    }
                  : p
              );

            if (victimMatch.side === "left") {
              nextLeftPlayers = applyVictim(nextLeftPlayers);
            } else {
              nextRightPlayers = applyVictim(nextRightPlayers);
            }
          }
        }
      }

      // Keep archived After Match snapshot roundHistory synced when TAB OCR refines final round winType!
      const nextAfterMatchSnapshot =
        parsedHistory !== null &&
        current.afterMatchSnapshot &&
        isStandardMatchWin(nextLeftScore, nextRightScore)
          ? {
              ...current.afterMatchSnapshot,
              roundHistory: nextRoundHistory,
            }
          : current.afterMatchSnapshot;

      const spikeDur = current.inGame.spikeDurationSeconds ?? 45;
      const buyDur = current.inGame.buyDurationSeconds ?? 30;
      const combatDur = current.inGame.combatDurationSeconds ?? 100;
      const nextPreSpikeSnapshot = spikeJustPlanted
        ? {
            phase: current.inGame.phase,
            durationSeconds: current.inGame.roundTimer.durationSeconds,
            remainingSeconds: Math.max(
              0,
              Math.round(getLiveRemainingSeconds(current.inGame.roundTimer))
            ),
            running: current.inGame.roundTimer.running,
            displayFormat: current.inGame.roundTimer.displayFormat,
          }
        : nextPhase === "buy"
          ? null
          : current.inGame.preSpikeSnapshot ?? null;

      return {
        ...current,
        afterMatchSnapshot: nextAfterMatchSnapshot,
        leftTeam: {
          ...current.leftTeam,
          side: nextLeftSide,
          matchScore: nextLeftScore,
          players: nextLeftPlayers,
        },
        rightTeam: {
          ...current.rightTeam,
          side: nextRightSide,
          matchScore: nextRightScore,
          players: nextRightPlayers,
        },
        inGame: {
          ...current.inGame,
          phase: nextPhase,
          showTabOverview: nextShowTabOverview,
          preSpikeSnapshot: nextPreSpikeSnapshot,
          roundNumber: nextRoundNumber,
          roundHistory: nextRoundHistory,
          activeBanner: nextActiveBanner,
          roundTimer: spikeJustPlanted
            ? {
                ...current.inGame.roundTimer,
                durationSeconds: spikeDur,
                remainingSeconds: spikeDur,
                running: true,
                startedAt: Date.now(),
                displayFormat: "seconds",
              }
            : typeof body.roundTimerSeconds === "number" &&
                Number.isFinite(body.roundTimerSeconds)
              ? {
                  ...current.inGame.roundTimer,
                  durationSeconds:
                    typeof body.roundTimerDuration === "number"
                      ? Math.max(1, Math.trunc(body.roundTimerDuration))
                      : nextPhase === "buy"
                        ? Math.max(buyDur, Math.trunc(body.roundTimerSeconds))
                        : Math.max(combatDur, Math.trunc(body.roundTimerSeconds)),
                  remainingSeconds: Math.max(0, Math.trunc(body.roundTimerSeconds)),
                  running: !body.timerPaused && body.roundTimerSeconds > 0,
                  startedAt:
                    !body.timerPaused && body.roundTimerSeconds > 0
                      ? Date.now()
                      : null,
                  displayFormat: "mmss",
                }
              : current.inGame.roundTimer,
          visionConnectedAt: Date.now(),
          visionSource: body.source ?? "full-auto-vision",
          visionStatusNote: body.statusNote ?? current.inGame.visionStatusNote,
        },
      };
    });

    // Auto-archive finished match into SQLite DB and auto-push to After Match overlay
    const nowWon = isStandardMatchWin(
      updated.leftTeam.matchScore,
      updated.rightTeam.matchScore
    );
    const shouldAutoArchive =
      updated.inGame.autoFinalizeMatch &&
      (body.matchEnded === true || (nowWon && !prevWon));

    let archivedMatchId: number | null = null;
    if (shouldAutoArchive) {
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
      const record = saveMatchResult(
        updated,
        mapName,
        body.matchEnded ? "auto-vision" : "auto-score"
      );
      archivedMatchId = record.id;
      updated = updateOverlayState((curr) => ({
        ...curr,
        afterMatchMode: "auto-db",
        activeMatchId: record.id,
        afterMatchSnapshot: record.snapshot,
      }));
    }

    return NextResponse.json(
      { ok: true, revision: updated.revision, archivedMatchId },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/ingame/telemetry] Failed:", err);
    try {
      logActivity({
        actor: "vision-ocr",
        category: "ERROR",
        action: "Vision OCR telemetry error",
        details: err instanceof Error ? err.message : String(err),
        ip: getClientIp(request),
      });
    } catch {
      // Ignore secondary logging failure
    }
    return NextResponse.json(
      { error: "Invalid telemetry payload" },
      { status: 400 }
    );
  }
}

export async function GET() {
  const s = getOverlayState();
  return NextResponse.json({
    visionConnectedAt: s.inGame.visionConnectedAt,
    visionSource: s.inGame.visionSource,
    visionStatusNote: s.inGame.visionStatusNote,
    phase: s.inGame.phase,
    roundNumber: s.inGame.roundNumber,
    activeMatchId: s.activeMatchId,
  });
}
