import fs from "node:fs";
import path from "node:path";
import type {
  BestOfFormat,
  BroadcastBannerState,
  InGameHudState,
  MapVetoState,
  OverlayState,
  PickTimerState,
  PlayerSlot,
  TeamState,
} from "@/types/overlay";
import {
  createDefaultPlayer,
  createDefaultState,
  DEFAULT_INGAME,
  DEFAULT_MAP_VETO,
  DEFAULT_OVERLAY_VISIBILITY,
  DEFAULT_ROUND_TIMER,
  DEFAULT_THEME,
  DEFAULT_TIMER,
} from "@/lib/defaults";
import { clampValorantScores } from "@/lib/valorant-rules";
import { createSeriesId, resizeMapVetoForBestOf } from "@/lib/map-veto";
import { enforceExclusiveVisibility } from "@/lib/overlay-visibility";

const DATA_DIR = path.join(process.cwd(), "data");
const STATE_FILE = path.join(DATA_DIR, "overlay-state.json");

type Listener = (state: OverlayState) => void;
export type StreamClientRole = "overlay" | "control";
export interface PresenceSnapshot {
  obsClients: number;
  totalClients: number;
}
type PresenceListener = (presence: PresenceSnapshot) => void;

interface OverlayStoreBus {
  state: OverlayState;
  listeners: Set<Listener>;
  overlayListeners: Set<Listener>;
  presenceListeners: Set<PresenceListener>;
}

const globalForStore = globalThis as unknown as {
  __valorantOverlayBus?: OverlayStoreBus;
};

function sanitizeTimer(
  raw: Partial<PickTimerState> | undefined,
  fallback: PickTimerState,
  maxSeconds = 3600
): PickTimerState {
  if (!raw) return { ...fallback };
  const clampedDuration = Math.max(
    1,
    Math.min(
      maxSeconds,
      Number.isFinite(raw.durationSeconds)
        ? Math.trunc(raw.durationSeconds!)
        : fallback.durationSeconds
    )
  );
  return {
    ...fallback,
    ...raw,
    durationSeconds: clampedDuration,
    remainingSeconds: Math.max(
      0,
      Math.min(
        maxSeconds,
        Number.isFinite(raw.remainingSeconds)
          ? raw.remainingSeconds!
          : fallback.remainingSeconds
      )
    ),
    displayFormat: raw.displayFormat === "mmss" ? "mmss" : "seconds",
  };
}

function sanitizePlayer(raw: Partial<PlayerSlot>, fallback: PlayerSlot): PlayerSlot {
  const charges =
    Array.isArray(raw.abilityCharges) && raw.abilityCharges.length === 3
      ? ([
          Math.max(0, Math.min(4, Math.trunc(raw.abilityCharges[0] ?? 0))),
          Math.max(0, Math.min(4, Math.trunc(raw.abilityCharges[1] ?? 0))),
          Math.max(0, Math.min(4, Math.trunc(raw.abilityCharges[2] ?? 0))),
        ] as [number, number, number])
      : fallback.abilityCharges;

  return createDefaultPlayer({
    ...fallback,
    ...raw,
    id: raw.id || fallback.id,
    active: typeof raw.active === "boolean" ? raw.active : fallback.active,
    name: typeof raw.name === "string" ? raw.name : fallback.name,
    hp: Number.isFinite(raw.hp)
      ? Math.max(0, Math.min(100, Math.trunc(raw.hp!)))
      : fallback.hp,
    armor: Number.isFinite(raw.armor)
      ? Math.max(0, Math.min(50, Math.trunc(raw.armor!)))
      : fallback.armor,
    credits: Number.isFinite(raw.credits)
      ? Math.max(0, Math.min(9000, Math.trunc(raw.credits!)))
      : fallback.credits,
    spent: Number.isFinite(raw.spent)
      ? Math.max(0, Math.min(9000, Math.trunc(raw.spent!)))
      : fallback.spent,
    ultMax: Number.isFinite(raw.ultMax)
      ? Math.max(5, Math.min(10, Math.trunc(raw.ultMax!)))
      : fallback.ultMax,
    ultPoints: Number.isFinite(raw.ultPoints)
      ? Math.max(0, Math.min(10, Math.trunc(raw.ultPoints!)))
      : fallback.ultPoints,
    abilityCharges: charges,
  });
}

function sanitizeOptionalCount(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) {
    return Math.max(0, Math.min(50, Math.trunc(val)));
  }
  return null;
}

function sanitizeTeam(
  raw: Partial<TeamState> | undefined,
  fallback: TeamState
): TeamState {
  if (!raw) return fallback;
  const players = fallback.players.map((fp, idx) =>
    sanitizePlayer(raw.players?.[idx] ?? {}, fp)
  );
  const cleanTag =
    typeof raw.shortTag === "string"
      ? raw.shortTag
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "")
          .slice(0, 5)
      : "";
  return {
    ...fallback,
    ...raw,
    shortTag: cleanTag || undefined,
    postPlantWinsOverride: sanitizeOptionalCount(raw.postPlantWinsOverride),
    postPlantTotalOverride: sanitizeOptionalCount(raw.postPlantTotalOverride),
    defusesOverride: sanitizeOptionalCount(raw.defusesOverride),
    players,
  };
}

function sanitizeBanner(
  raw: Partial<BroadcastBannerState> | null | undefined
): BroadcastBannerState | null {
  if (!raw) return null;
  if (raw.type !== "timeout" && raw.type !== "ace" && raw.type !== "round-win") {
    return null;
  }
  const team: "left" | "right" = raw.team === "right" ? "right" : "left";
  const triggeredAt =
    typeof raw.triggeredAt === "number" && Number.isFinite(raw.triggeredAt)
      ? Math.trunc(raw.triggeredAt)
      : Date.now();
  const durationMs =
    raw.durationMs === null
      ? null
      : typeof raw.durationMs === "number" && Number.isFinite(raw.durationMs)
        ? Math.max(1500, Math.min(180000, Math.trunc(raw.durationMs)))
        : raw.type === "timeout"
          ? 60000
          : 5500;
  const roundNumber =
    typeof raw.roundNumber === "number" && Number.isFinite(raw.roundNumber)
      ? Math.max(1, Math.min(99, Math.trunc(raw.roundNumber)))
      : undefined;
  return { type: raw.type, team, triggeredAt, durationMs, roundNumber };
}

function sanitizeInGame(raw: Partial<InGameHudState> | undefined): InGameHudState {
  if (!raw) {
    return {
      ...DEFAULT_INGAME,
      sponsors: DEFAULT_INGAME.sponsors.map((s) => ({ ...s })),
      seriesMaps: DEFAULT_INGAME.seriesMaps.map((m) => ({ ...m })),
      roundTimer: { ...DEFAULT_ROUND_TIMER },
      roundHistory: DEFAULT_INGAME.roundHistory.map((r) => ({ ...r })),
      leftTimeoutsRemaining: 2,
      rightTimeoutsRemaining: 2,
      activeBanner: null,
    };
  }
  return {
    ...DEFAULT_INGAME,
    ...raw,
    sponsors:
      Array.isArray(raw.sponsors) && raw.sponsors.length > 0
        ? raw.sponsors.slice(0, 12)
        : DEFAULT_INGAME.sponsors.map((s) => ({ ...s })),
    sponsorRotateSeconds: Number.isFinite(raw.sponsorRotateSeconds)
      ? Math.max(2, Math.min(30, Math.trunc(raw.sponsorRotateSeconds!)))
      : DEFAULT_INGAME.sponsorRotateSeconds,
    seriesMaps:
      Array.isArray(raw.seriesMaps) && raw.seriesMaps.length > 0
        ? raw.seriesMaps.slice(0, 5)
        : DEFAULT_INGAME.seriesMaps.map((m) => ({ ...m })),
    roundNumber: Number.isFinite(raw.roundNumber)
      ? Math.max(1, Math.min(99, Math.trunc(raw.roundNumber!)))
      : DEFAULT_INGAME.roundNumber,
    phase:
      raw.phase === "buy" ||
      raw.phase === "combat" ||
      raw.phase === "spike" ||
      raw.phase === "round-end"
        ? raw.phase
        : DEFAULT_INGAME.phase,
    roundTimer: sanitizeTimer(raw.roundTimer, DEFAULT_ROUND_TIMER),
    roundHistory: Array.isArray(raw.roundHistory)
      ? raw.roundHistory.slice(0, 80)
      : DEFAULT_INGAME.roundHistory.map((r) => ({ ...r })),
    leftTimeoutsRemaining: Number.isFinite(raw.leftTimeoutsRemaining)
      ? Math.max(0, Math.min(2, Math.trunc(raw.leftTimeoutsRemaining!)))
      : 2,
    rightTimeoutsRemaining: Number.isFinite(raw.rightTimeoutsRemaining)
      ? Math.max(0, Math.min(2, Math.trunc(raw.rightTimeoutsRemaining!)))
      : 2,
    buyDurationSeconds:
      typeof raw.buyDurationSeconds === "number" &&
      Number.isFinite(raw.buyDurationSeconds)
        ? Math.max(5, Math.min(300, Math.trunc(raw.buyDurationSeconds)))
        : 30,
    combatDurationSeconds:
      typeof raw.combatDurationSeconds === "number" &&
      Number.isFinite(raw.combatDurationSeconds)
        ? Math.max(10, Math.min(600, Math.trunc(raw.combatDurationSeconds)))
        : 100,
    spikeDurationSeconds:
      typeof raw.spikeDurationSeconds === "number" &&
      Number.isFinite(raw.spikeDurationSeconds)
        ? Math.max(10, Math.min(120, Math.trunc(raw.spikeDurationSeconds)))
        : 45,
    preSpikeSnapshot: raw.preSpikeSnapshot ?? null,
    activeBanner: sanitizeBanner(raw.activeBanner),
  };
}

function sanitizeMapVeto(
  raw: Partial<MapVetoState> | undefined,
  bestOf: BestOfFormat
): MapVetoState {
  if (!raw || !Array.isArray(raw.bans) || !Array.isArray(raw.picks)) {
    return resizeMapVetoForBestOf(DEFAULT_MAP_VETO, bestOf);
  }
  const firstTurn: "left" | "right" = raw.firstTurn === "right" ? "right" : "left";
  const cleaned: MapVetoState = {
    firstTurn,
    bans: raw.bans.map((b, idx) => ({
      id: b?.id || `ban-${idx + 1}`,
      team: b?.team === "right" ? "right" : "left",
      mapId: typeof b?.mapId === "string" && b.mapId.trim() ? b.mapId : null,
    })),
    picks: raw.picks.map((p, idx) => ({
      id: p?.id || `pick-${idx + 1}`,
      mapId: typeof p?.mapId === "string" && p.mapId.trim() ? p.mapId : null,
      pickedBy:
        p?.pickedBy === "left" || p?.pickedBy === "right" || p?.pickedBy === "decider"
          ? p.pickedBy
          : "decider",
      defTeam: p?.defTeam === "right" ? "right" : "left",
    })),
    activeMapIndex: Number.isFinite(raw.activeMapIndex)
      ? Math.max(0, Math.trunc(raw.activeMapIndex!))
      : 0,
  };
  return resizeMapVetoForBestOf(cleaned, bestOf, firstTurn);
}

function sanitizeState(
  raw: Partial<OverlayState> | null,
  prevState?: OverlayState | null
): OverlayState {
  const base = createDefaultState();
  if (!raw) return base;

  const rawTheme = raw.theme
    ? (raw.theme.accentPrimary === "#23d5e5" &&
        raw.theme.accentLime === "#8fe319") ||
      (raw.theme.teamLeftBar === "#38bdf8" &&
        raw.theme.teamRightBar === "#f43f5e" &&
        raw.theme.accentPrimary === "#f5b82e")
      ? {
          ...DEFAULT_THEME,
          tournamentLogoUrl: raw.theme.tournamentLogoUrl ?? null,
        }
      : { ...DEFAULT_THEME, ...raw.theme }
    : { ...DEFAULT_THEME };

  const sanitizedLeft = sanitizeTeam(raw.leftTeam, base.leftTeam);
  const sanitizedRight = sanitizeTeam(raw.rightTeam, base.rightTeam);
  const clampedScores = clampValorantScores(
    sanitizedLeft.matchScore,
    sanitizedRight.matchScore
  );
  sanitizedLeft.matchScore = clampedScores.left;
  sanitizedRight.matchScore = clampedScores.right;

  const bestOf: BestOfFormat =
    raw.bestOf === 1 || raw.bestOf === 3 || raw.bestOf === 5
      ? raw.bestOf
      : base.bestOf;

  return {
    ...base,
    ...raw,
    revision: typeof raw.revision === "number" ? raw.revision : base.revision,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
    seriesId:
      typeof raw.seriesId === "string" && raw.seriesId.trim()
        ? raw.seriesId.trim()
        : createSeriesId(),
    bestOf,
    mapId: typeof raw.mapId === "string" && raw.mapId ? raw.mapId : base.mapId,
    afterMatchMapId:
      typeof raw.afterMatchMapId === "string" && raw.afterMatchMapId.trim() !== ""
        ? raw.afterMatchMapId
        : null,
    autoSortAfterMatch:
      typeof raw.autoSortAfterMatch === "boolean"
        ? raw.autoSortAfterMatch
        : base.autoSortAfterMatch,
    afterMatchMode: raw.afterMatchMode === "live" ? "live" : "auto-db",
    activeMatchId:
      typeof raw.activeMatchId === "number" ? raw.activeMatchId : null,
    afterMatchSnapshot: raw.afterMatchSnapshot ?? null,
    overlayVisibility: enforceExclusiveVisibility(
      {
        mapVeto:
          typeof raw.overlayVisibility?.mapVeto === "boolean"
            ? raw.overlayVisibility.mapVeto
            : DEFAULT_OVERLAY_VISIBILITY.mapVeto,
        agentPick:
          typeof raw.overlayVisibility?.agentPick === "boolean"
            ? raw.overlayVisibility.agentPick
            : DEFAULT_OVERLAY_VISIBILITY.agentPick,
        inGame:
          typeof raw.overlayVisibility?.inGame === "boolean"
            ? raw.overlayVisibility.inGame
            : DEFAULT_OVERLAY_VISIBILITY.inGame,
        afterMatch:
          typeof raw.overlayVisibility?.afterMatch === "boolean"
            ? raw.overlayVisibility.afterMatch
            : DEFAULT_OVERLAY_VISIBILITY.afterMatch,
        mapVetoSeq:
          typeof raw.overlayVisibility?.mapVetoSeq === "number" &&
          Number.isFinite(raw.overlayVisibility.mapVetoSeq)
            ? Math.max(1, Math.trunc(raw.overlayVisibility.mapVetoSeq))
            : DEFAULT_OVERLAY_VISIBILITY.mapVetoSeq,
        agentPickSeq:
          typeof raw.overlayVisibility?.agentPickSeq === "number" &&
          Number.isFinite(raw.overlayVisibility.agentPickSeq)
            ? Math.max(1, Math.trunc(raw.overlayVisibility.agentPickSeq))
            : DEFAULT_OVERLAY_VISIBILITY.agentPickSeq,
        inGameSeq:
          typeof raw.overlayVisibility?.inGameSeq === "number" &&
          Number.isFinite(raw.overlayVisibility.inGameSeq)
            ? Math.max(1, Math.trunc(raw.overlayVisibility.inGameSeq))
            : DEFAULT_OVERLAY_VISIBILITY.inGameSeq,
        afterMatchSeq:
          typeof raw.overlayVisibility?.afterMatchSeq === "number" &&
          Number.isFinite(raw.overlayVisibility.afterMatchSeq)
            ? Math.max(1, Math.trunc(raw.overlayVisibility.afterMatchSeq))
            : DEFAULT_OVERLAY_VISIBILITY.afterMatchSeq,
      },
      prevState?.overlayVisibility
    ),
    mapVeto: sanitizeMapVeto(raw.mapVeto, bestOf),
    timer: sanitizeTimer(raw.timer, DEFAULT_TIMER, 60),
    inGame: sanitizeInGame(raw.inGame),
    leftTeam: sanitizedLeft,
    rightTeam: sanitizedRight,
    theme: rawTheme,
  };
}

function loadInitialState(): OverlayState {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const content = fs.readFileSync(STATE_FILE, "utf-8");
      const parsed = JSON.parse(content) as Partial<OverlayState>;
      return sanitizeState(parsed);
    }
  } catch (err) {
    console.error("[store] Failed reading overlay-state.json, resetting to defaults:", err);
  }
  const initial = createDefaultState();
  persistState(initial);
  return initial;
}

function persistState(state: OverlayState): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf-8");
    fs.renameSync(tmp, STATE_FILE);
  } catch (err) {
    console.error("[store] Failed writing overlay-state.json:", err);
  }
}

function getBus(): OverlayStoreBus {
  if (!globalForStore.__valorantOverlayBus) {
    globalForStore.__valorantOverlayBus = {
      state: loadInitialState(),
      listeners: new Set<Listener>(),
      overlayListeners: new Set<Listener>(),
      presenceListeners: new Set<PresenceListener>(),
    };
  }
  const bus = globalForStore.__valorantOverlayBus;
  if (!bus.overlayListeners) bus.overlayListeners = new Set<Listener>();
  if (!bus.presenceListeners) bus.presenceListeners = new Set<PresenceListener>();
  return bus;
}

function broadcastPresence(bus: OverlayStoreBus): void {
  const snapshot: PresenceSnapshot = {
    obsClients: bus.overlayListeners.size,
    totalClients: bus.listeners.size,
  };
  for (const fn of bus.presenceListeners) {
    try {
      fn(snapshot);
    } catch {
      bus.presenceListeners.delete(fn);
    }
  }
}

export function getOverlayState(): OverlayState {
  const bus = getBus();
  if (
    !bus.state.timer ||
    bus.state.timer.durationSeconds > 60 ||
    !bus.state.overlayVisibility ||
    typeof bus.state.overlayVisibility.mapVeto !== "boolean" ||
    !bus.state.mapVeto ||
    !bus.state.seriesId ||
    !bus.state.inGame ||
    !Array.isArray(bus.state.inGame.sponsors) ||
    !Array.isArray(bus.state.inGame.seriesMaps) ||
    typeof bus.state.leftTeam.players[0]?.hp !== "number" ||
    typeof bus.state.leftTeam.players[0]?.active !== "boolean"
  ) {
    bus.state = sanitizeState(bus.state);
    persistState(bus.state);
  }
  return bus.state;
}

export function updateOverlayState(
  updater: OverlayState | ((current: OverlayState) => OverlayState)
): OverlayState {
  const bus = getBus();
  const nextRaw =
    typeof updater === "function" ? updater(bus.state) : updater;

  const nextState: OverlayState = {
    ...sanitizeState(nextRaw, bus.state),
    revision: bus.state.revision + 1,
    updatedAt: Date.now(),
  };

  bus.state = nextState;
  persistState(nextState);

  for (const listener of bus.listeners) {
    try {
      listener(nextState);
    } catch {
      bus.listeners.delete(listener);
    }
  }

  return nextState;
}

export function subscribeOverlayState(
  listener: Listener,
  role: StreamClientRole = "control"
): () => void {
  const bus = getBus();
  bus.listeners.add(listener);
  if (role === "overlay") {
    bus.overlayListeners.add(listener);
  }
  broadcastPresence(bus);
  return () => {
    bus.listeners.delete(listener);
    if (role === "overlay") {
      bus.overlayListeners.delete(listener);
    }
    broadcastPresence(bus);
  };
}

export function subscribePresence(listener: PresenceListener): () => void {
  const bus = getBus();
  bus.presenceListeners.add(listener);
  return () => {
    bus.presenceListeners.delete(listener);
  };
}

export function getPresenceSnapshot(): PresenceSnapshot {
  const bus = getBus();
  return {
    obsClients: bus.overlayListeners.size,
    totalClients: bus.listeners.size,
  };
}

export function getActiveClientCount(): number {
  return getBus().listeners.size;
}
