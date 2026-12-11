"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Clock,
  Eye,
  EyeOff,
  Flame,
  Heart,
  Minus,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Shield,
  Skull,
  Sparkles,
  Timer,
  TriangleAlert,
  Trophy,
  Undo2,
  X,
} from "lucide-react";
import type {
  BroadcastBannerType,
  InGameHudState,
  OverlayState,
  PlayerSlot,
  RoundHistoryEntry,
  RoundWinType,
  TeamState,
  ValorantAgent,
  ValorantWeapon,
} from "@/types/overlay";
import { WEAPON_IDS } from "@/lib/defaults";
import { deriveTeamTag, getActivePlayers } from "@/lib/stats";
import { formatBroadcastTimer, getLiveRemainingSeconds } from "@/lib/timer";
import {
  canIncrementTeamScore,
  clampValorantScores,
  getMatchScoreStatus,
  shouldSwapSidesForScoreChange,
} from "@/lib/valorant-rules";
import { applySyncedRoundWin } from "@/lib/round-sync";
import { getActiveOverlaySource } from "@/lib/overlay-visibility";
import { RoundWinGlyph } from "@/components/overlay/RoundWinGlyph";
import { TeamLogoDisplay } from "@/components/overlay/BroadcastLogos";

interface InGameEditorProps {
  state: OverlayState;
  agentsById: Map<string, ValorantAgent>;
  weapons: ValorantWeapon[];
  onCommit: (next: OverlayState) => void;
}

const WIN_TYPES: { id: RoundWinType; label: string }[] = [
  { id: "elim", label: "Elim" },
  { id: "detonated", label: "Detonate" },
  { id: "defused", label: "Defuse" },
  { id: "time", label: "Time" },
];

export function InGameEditor({
  state,
  agentsById,
  weapons,
  onCommit,
}: InGameEditorProps) {
  const { inGame, leftTeam, rightTeam, theme } = state;
  const [winType, setWinType] = useState<RoundWinType>("elim");
  const [editingRound, setEditingRound] = useState<number | null>(null);
  const [editingClock, setEditingClock] = useState(false);
  const [clockInput, setClockInput] = useState("");
  const [buyDurInput, setBuyDurInput] = useState(
    String(state.inGame.buyDurationSeconds ?? 30)
  );
  const [combatDurInput, setCombatDurInput] = useState(
    String(state.inGame.combatDurationSeconds ?? 100)
  );
  const [spikeDurInput, setSpikeDurInput] = useState(
    String(state.inGame.spikeDurationSeconds ?? 45)
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [liveRemaining, setLiveRemaining] = useState<number>(() =>
    getLiveRemainingSeconds(inGame.roundTimer)
  );

  useEffect(() => {
    const b = inGame.activeBanner;
    if (!b || !b.durationMs) return;
    if (Date.now() >= b.triggeredAt + b.durationMs) return;
    const t = setInterval(() => setNowMs(Date.now()), 300);
    return () => clearInterval(t);
  }, [inGame.activeBanner]);

  useEffect(() => {
    setLiveRemaining(getLiveRemainingSeconds(inGame.roundTimer));
    if (!inGame.roundTimer.running || inGame.roundTimer.startedAt === null) {
      return;
    }
    const interval = setInterval(() => {
      const next = getLiveRemainingSeconds(inGame.roundTimer);
      setLiveRemaining(next);
      if (next <= 0) clearInterval(interval);
    }, 100);
    return () => clearInterval(interval);
  }, [inGame.roundTimer]);

  const canLeftWin = canIncrementTeamScore(
    "left",
    leftTeam.matchScore,
    rightTeam.matchScore
  );
  const canRightWin = canIncrementTeamScore(
    "right",
    leftTeam.matchScore,
    rightTeam.matchScore
  );
  const scoreStatus = getMatchScoreStatus(
    leftTeam.matchScore,
    rightTeam.matchScore
  );

  const updateInGame = (updater: (curr: InGameHudState) => InGameHudState) => {
    onCommit({
      ...state,
      inGame: updater(state.inGame),
    });
  };

  const updatePlayer = (
    teamKey: "leftTeam" | "rightTeam",
    playerId: string,
    updater: (player: PlayerSlot) => PlayerSlot
  ) => {
    onCommit({
      ...state,
      [teamKey]: {
        ...state[teamKey],
        players: state[teamKey].players.map((p) =>
          p.id === playerId ? updater(p) : p
        ),
      },
    });
  };

  const handleToggleSpikeCarrier = (playerId: string) => {
    const alreadyHolding = [...leftTeam.players, ...rightTeam.players].some(
      (p) => p.id === playerId && p.hasSpike
    );
    const setSpikeOnTeam = (team: TeamState): TeamState => ({
      ...team,
      players: team.players.map((p) => ({
        ...p,
        hasSpike: !alreadyHolding && p.id === playerId,
      })),
    });
    onCommit({
      ...state,
      leftTeam: setSpikeOnTeam(leftTeam),
      rightTeam: setSpikeOnTeam(rightTeam),
    });
  };

  const handleTimerToggle = () => {
    const rem = getLiveRemainingSeconds(inGame.roundTimer);
    if (inGame.roundTimer.running) {
      updateInGame((curr) => ({
        ...curr,
        roundTimer: {
          ...curr.roundTimer,
          running: false,
          startedAt: null,
          remainingSeconds: rem,
        },
      }));
    } else {
      updateInGame((curr) => ({
        ...curr,
        roundTimer: {
          ...curr.roundTimer,
          running: true,
          startedAt: Date.now(),
          remainingSeconds: rem <= 0.1 ? curr.roundTimer.durationSeconds : rem,
        },
      }));
    }
  };

  const parseClockInputToSeconds = (raw: string): number | null => {
    const cleaned = raw.trim();
    if (!cleaned) return null;
    if (cleaned.includes(":")) {
      const [mStr, sStr] = cleaned.split(":");
      const mins = parseInt(mStr || "0", 10);
      const secs = parseInt(sStr || "0", 10);
      if (Number.isNaN(mins) || Number.isNaN(secs) || mins < 0 || secs < 0) {
        return null;
      }
      return Math.max(0, Math.min(600, mins * 60 + secs));
    }
    const sec = parseInt(cleaned, 10);
    if (Number.isNaN(sec) || sec < 0) return null;
    return Math.max(0, Math.min(600, sec));
  };

  const openClockEditor = () => {
    const nextOpen = !editingClock;
    setEditingClock(nextOpen);
    if (nextOpen) {
      setClockInput(
        formatBroadcastTimer(liveRemaining, inGame.roundTimer.displayFormat)
      );
      setBuyDurInput(String(inGame.buyDurationSeconds ?? 30));
      setCombatDurInput(String(inGame.combatDurationSeconds ?? 100));
      setSpikeDurInput(String(inGame.spikeDurationSeconds ?? 45));
    }
  };

  const handleApplyClockAndDurations = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const nextBuy = Math.max(
      5,
      Math.min(300, parseInt(buyDurInput, 10) || (inGame.buyDurationSeconds ?? 30))
    );
    const nextCombat = Math.max(
      10,
      Math.min(600, parseInt(combatDurInput, 10) || (inGame.combatDurationSeconds ?? 100))
    );
    const nextSpike = Math.max(
      10,
      Math.min(120, parseInt(spikeDurInput, 10) || (inGame.spikeDurationSeconds ?? 45))
    );
    const parsedLive = parseClockInputToSeconds(clockInput);
    const phaseDefaultDur =
      inGame.phase === "buy"
        ? nextBuy
        : inGame.phase === "spike"
          ? nextSpike
          : nextCombat;
    const targetRem = parsedLive ?? Math.round(liveRemaining);
    const targetDur = Math.max(phaseDefaultDur, targetRem);

    updateInGame((curr) => ({
      ...curr,
      buyDurationSeconds: nextBuy,
      combatDurationSeconds: nextCombat,
      spikeDurationSeconds: nextSpike,
      roundTimer: {
        ...curr.roundTimer,
        durationSeconds: targetDur,
        remainingSeconds: targetRem,
        startedAt: curr.roundTimer.running ? Date.now() : null,
      },
    }));
    setEditingClock(false);
  };

  const handleTimerReset = (seconds?: number) => {
    const phaseDur =
      inGame.phase === "buy"
        ? (inGame.buyDurationSeconds ?? 30)
        : inGame.phase === "spike"
          ? (inGame.spikeDurationSeconds ?? 45)
          : (inGame.combatDurationSeconds ?? 100);
    const dur = seconds ?? phaseDur;
    updateInGame((curr) => ({
      ...curr,
      roundTimer: {
        ...curr.roundTimer,
        durationSeconds: dur,
        remainingSeconds: dur,
        running: false,
        startedAt: null,
      },
    }));
  };

  const reviveAllTeam = (team: TeamState): TeamState => ({
    ...team,
    players: team.players.map((p) => ({ ...p, alive: true, hp: 100 })),
  });

  const handleReviveAll = () => {
    onCommit({
      ...state,
      leftTeam: reviveAllTeam(leftTeam),
      rightTeam: reviveAllTeam(rightTeam),
    });
  };

  const handleRecordRoundWin = (winner: "left" | "right") => {
    const result = applySyncedRoundWin(state, winner, {
      explicitWinType: winType,
      showBanner: false,
      transitionToBuy: true,
    });
    if (result.didIncrement) {
      onCommit(result.state);
    }
  };

  const handleUndoLastRound = () => {
    if (inGame.roundHistory.length === 0) return;
    const sorted = [...inGame.roundHistory].sort(
      (a, b) => a.roundNumber - b.roundNumber
    );
    const last = sorted[sorted.length - 1];
    const nextLeft =
      last.winner === "left"
        ? Math.max(0, leftTeam.matchScore - 1)
        : leftTeam.matchScore;
    const nextRight =
      last.winner === "right"
        ? Math.max(0, rightTeam.matchScore - 1)
        : rightTeam.matchScore;
    const swapSides = shouldSwapSidesForScoreChange(
      leftTeam.matchScore,
      rightTeam.matchScore,
      nextLeft,
      nextRight
    );
    if (editingRound === last.roundNumber) {
      setEditingRound(null);
    }
    onCommit({
      ...state,
      leftTeam: {
        ...leftTeam,
        side: swapSides
          ? leftTeam.side === "ATK"
            ? "DEF"
            : "ATK"
          : leftTeam.side,
        matchScore: nextLeft,
      },
      rightTeam: {
        ...rightTeam,
        side: swapSides
          ? rightTeam.side === "ATK"
            ? "DEF"
            : "ATK"
          : rightTeam.side,
        matchScore: nextRight,
      },
      inGame: {
        ...inGame,
        roundNumber: Math.max(1, last.roundNumber),
        roundHistory: sorted.slice(0, -1),
      },
    });
  };

  /**
   * Direct zero-rollback edit of any past round (change Win Type, Winner, or Post-Plant flag in 1 click!)
   */
  const handleEditRoundEntry = (
    roundNum: number,
    patch: Partial<Pick<RoundHistoryEntry, "winner" | "winType" | "spikePlantedBy">>
  ) => {
    const existingMap = new Map(inGame.roundHistory.map((h) => [h.roundNumber, h]));
    const currentEntry = existingMap.get(roundNum);
    const nextWinner = patch.winner ?? currentEntry?.winner ?? "left";
    const nextWinType = patch.winType ?? currentEntry?.winType ?? "elim";

    let nextSpikePlantedBy: "left" | "right" | null;
    if (nextWinType === "detonated") {
      nextSpikePlantedBy = nextWinner;
    } else if (nextWinType === "defused") {
      nextSpikePlantedBy = nextWinner === "left" ? "right" : "left";
    } else if (nextWinType === "time") {
      nextSpikePlantedBy = null;
    } else if (patch.spikePlantedBy !== undefined) {
      nextSpikePlantedBy = patch.spikePlantedBy;
    } else {
      nextSpikePlantedBy = currentEntry?.spikePlantedBy ?? null;
    }

    existingMap.set(roundNum, {
      roundNumber: roundNum,
      winner: nextWinner,
      winType: nextWinType,
      spikePlantedBy: nextSpikePlantedBy,
      pendingOcrWinType: false,
      manuallyEdited: true,
    });

    const nextHistory = Array.from(existingMap.values()).sort(
      (a, b) => a.roundNumber - b.roundNumber
    );

    // Only recalculate team scores if winner actually flipped or a missing round was created
    const winnerChanged = !currentEntry || currentEntry.winner !== nextWinner;
    let nextLeft = leftTeam.matchScore;
    let nextRight = rightTeam.matchScore;
    if (winnerChanged) {
      const rawL = nextHistory.filter((h) => h.winner === "left").length;
      const rawR = nextHistory.filter((h) => h.winner === "right").length;
      const clamped = clampValorantScores(rawL, rawR);
      nextLeft = clamped.left;
      nextRight = clamped.right;
    }

    const swapSides = shouldSwapSidesForScoreChange(
      leftTeam.matchScore,
      rightTeam.matchScore,
      nextLeft,
      nextRight
    );

    onCommit({
      ...state,
      leftTeam: {
        ...leftTeam,
        side: swapSides
          ? leftTeam.side === "ATK"
            ? "DEF"
            : "ATK"
          : leftTeam.side,
        matchScore: nextLeft,
      },
      rightTeam: {
        ...rightTeam,
        side: swapSides
          ? rightTeam.side === "ATK"
            ? "DEF"
            : "ATK"
          : rightTeam.side,
        matchScore: nextRight,
      },
      inGame: {
        ...inGame,
        roundNumber: Math.max(1, nextLeft + nextRight + 1),
        roundHistory: nextHistory,
      },
    });
  };

  const handleFullBuyAll = () => {
    const equipTeam = (t: TeamState): TeamState => ({
      ...t,
      players: t.players.map((p) => ({
        ...p,
        alive: true,
        hp: 100,
        armor: 50,
        weaponId: WEAPON_IDS.vandal,
      })),
    });
    onCommit({
      ...state,
      leftTeam: equipTeam(leftTeam),
      rightTeam: equipTeam(rightTeam),
    });
  };

  const leftTag = deriveTeamTag(leftTeam.name, leftTeam.shortTag);
  const rightTag = deriveTeamTag(rightTeam.name, rightTeam.shortTag);
  const leftTimeouts = inGame.leftTimeoutsRemaining ?? 2;
  const rightTimeouts = inGame.rightTimeoutsRemaining ?? 2;
  const isInGameLiveOn =
    getActiveOverlaySource(state.overlayVisibility) === "inGame" &&
    inGame.phase !== "buy" &&
    !inGame.showTabOverview;

  const liveBanner =
    isInGameLiveOn &&
    inGame.activeBanner &&
    (inGame.activeBanner.durationMs === null ||
      nowMs < inGame.activeBanner.triggeredAt + inGame.activeBanner.durationMs)
      ? inGame.activeBanner
      : null;

  const liveBannerRemainingSec =
    liveBanner && liveBanner.durationMs
      ? Math.max(
          0,
          Math.ceil((liveBanner.triggeredAt + liveBanner.durationMs - nowMs) / 1000)
        )
      : null;

  const handleCallTimeout = (side: "left" | "right") => {
    if (!isInGameLiveOn) return;
    const isSameTimeoutActive =
      liveBanner?.type === "timeout" && liveBanner.team === side;
    if (isSameTimeoutActive) {
      updateInGame((curr) => ({ ...curr, activeBanner: null }));
      return;
    }

    const remField =
      side === "left" ? "leftTimeoutsRemaining" : "rightTimeoutsRemaining";
    const currentRem = side === "left" ? leftTimeouts : rightTimeouts;
    if (currentRem <= 0) return;

    const now = Date.now();
    setNowMs(now);
    updateInGame((curr) => ({
      ...curr,
      [remField]: Math.max(0, currentRem - 1),
      activeBanner: {
        type: "timeout",
        team: side,
        triggeredAt: now,
        durationMs: 60000,
      },
    }));
  };

  const handleAdjustTimeouts = (side: "left" | "right", delta: number) => {
    const remField =
      side === "left" ? "leftTimeoutsRemaining" : "rightTimeoutsRemaining";
    const currentRem = side === "left" ? leftTimeouts : rightTimeouts;
    const nextVal = Math.max(0, Math.min(2, currentRem + delta));
    if (nextVal === currentRem) return;
    updateInGame((curr) => ({ ...curr, [remField]: nextVal }));
  };

  const handleResetTimeouts = () => {
    updateInGame((curr) => ({
      ...curr,
      leftTimeoutsRemaining: 2,
      rightTimeoutsRemaining: 2,
      activeBanner:
        curr.activeBanner?.type === "timeout" ? null : curr.activeBanner,
    }));
  };

  const handleTriggerCelebration = (
    type: Extract<BroadcastBannerType, "ace" | "round-win">,
    side: "left" | "right"
  ) => {
    if (!isInGameLiveOn) return;
    const now = Date.now();
    setNowMs(now);
    if (type === "round-win") {
      const result = applySyncedRoundWin(state, side, {
        showBanner: true,
        transitionToBuy: false,
        now,
      });
      if (result.state !== state) {
        onCommit(result.state);
      }
      return;
    }

    const teamSide = side === "left" ? leftTeam.side : rightTeam.side;
    updateInGame((curr) => ({
      ...curr,
      activeBanner: {
        type: "ace",
        team: side,
        side: teamSide,
        triggeredAt: now,
        durationMs: 5500,
        roundNumber: Math.max(
          1,
          leftTeam.matchScore + rightTeam.matchScore || curr.roundNumber
        ),
      },
    }));
  };

  const handleDismissBanner = () => {
    updateInGame((curr) => ({ ...curr, activeBanner: null }));
  };

  const parseIntSafe = (val: string, max = 9999) => {
    const n = parseInt(val, 10);
    return Number.isNaN(n) ? 0 : Math.max(0, Math.min(max, n));
  };

  const renderTeamCombatPanel = (
    teamKey: "leftTeam" | "rightTeam",
    accentHex: string
  ) => {
    const team = state[teamKey];
    return (
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-3.5 sm:p-4 flex flex-col gap-2.5">
        <div className="flex items-center justify-between pb-2 border-b border-zinc-800/80">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-2.5 h-5 rounded-full shrink-0"
              style={{ backgroundColor: accentHex }}
            />
            <span className="font-broadcast font-bold uppercase text-base text-white truncate">
              {team.name}
            </span>
            <span className="text-[11px] font-broadcast uppercase px-1.5 py-0.5 rounded bg-zinc-800/90 text-zinc-300">
              {team.side}
            </span>
          </div>
          <span className="text-[11px] text-zinc-400">
            {getActivePlayers(team).filter((p) => p.alive).length}/
            {getActivePlayers(team).length} Alive
          </span>
        </div>

        <div className="flex flex-col gap-2">
          {getActivePlayers(team).map((player) => {
            const agent = player.agentId
              ? agentsById.get(player.agentId)
              : undefined;
            const isUltReady = player.ultPoints >= player.ultMax;
            const isSpectated = inGame.spectatedPlayerId === player.id;

            return (
              <div
                key={player.id}
                className={`p-2.5 rounded-lg border flex flex-col gap-2 transition-colors ${
                  !player.alive
                    ? "bg-[#0a0a0d] border-zinc-800/70 opacity-65"
                    : player.hasSpike
                      ? "bg-[#18160d] border-amber-400/75"
                      : isSpectated
                        ? "bg-[#18181f] border-zinc-500"
                        : "bg-[#0c0c0f] border-zinc-800/90"
                }`}
              >
                {/* Row 1: Agent + IGN + Alive/Dead + Spike + Spectate + Ult */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-9 h-9 rounded overflow-hidden bg-zinc-900 shrink-0">
                      {agent && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={agent.displayIcon}
                          alt={agent.displayName}
                          className={`w-full h-full object-cover ${
                            !player.alive ? "grayscale brightness-50" : ""
                          }`}
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-broadcast font-bold uppercase text-sm text-white truncate">
                        {player.name}
                      </div>
                      <div className="text-[10px] font-broadcast uppercase text-zinc-400">
                        {agent?.displayName ?? "Agent"}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updatePlayer(teamKey, player.id, (p) => ({
                          ...p,
                          alive: !p.alive,
                          hp: !p.alive ? 100 : 0,
                        }))
                      }
                      className={`px-2 py-1 rounded text-[11px] font-bold uppercase flex items-center gap-1 border transition-colors ${
                        player.alive
                          ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500/70 text-emerald-300 hover:brightness-110"
                          : "bg-zinc-900 border-zinc-700 text-zinc-400 hover:border-emerald-500/60 hover:text-emerald-300"
                      }`}
                    >
                      {player.alive ? (
                        <>
                          <Heart className="w-3 h-3" /> Alive
                        </>
                      ) : (
                        <>
                          <Skull className="w-3 h-3" /> Dead
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleSpikeCarrier(player.id)}
                      className={`px-2 py-1 rounded text-[11px] font-broadcast font-bold uppercase flex items-center gap-1 border transition-colors ${
                        player.hasSpike
                          ? "bg-amber-400/15 border-amber-400 text-amber-300"
                          : "bg-[#16161b] border-zinc-800 text-zinc-400 hover:text-amber-300 hover:border-amber-400/50"
                      }`}
                      title="Toggle Spike carrier icon"
                    >
                      <TriangleAlert className="w-3 h-3" />
                      Spike
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        updateInGame((curr) => ({
                          ...curr,
                          spectatedPlayerId:
                            curr.spectatedPlayerId === player.id
                              ? null
                              : player.id,
                        }))
                      }
                      className={`p-1.5 transition-colors ${
                        isSpectated
                          ? "text-white"
                          : "text-zinc-500 hover:text-zinc-200"
                      }`}
                      title="Highlight spectated player"
                    >
                      <Eye className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        updatePlayer(teamKey, player.id, (p) => ({
                          ...p,
                          ultPoints: isUltReady ? 0 : p.ultMax,
                        }))
                      }
                      className={`px-2 py-1 rounded text-[11px] font-numeral font-bold border transition-colors ${
                        isUltReady
                          ? "bg-amber-400/15 border-amber-400/75 text-amber-300"
                          : "bg-[#16161b] border-zinc-800 text-zinc-400 hover:text-white"
                      }`}
                    >
                      ULT{" "}
                      {isUltReady
                        ? "READY"
                        : `${player.ultPoints}/${player.ultMax}`}
                    </button>
                  </div>
                </div>

                {/* Row 2: Responsive Loadout / Credits / KDA */}
                <div className="grid grid-cols-2 sm:grid-cols-[68px_1fr_84px_110px] gap-1.5 items-center text-xs">
                  <select
                    value={player.armor}
                    onChange={(e) =>
                      updatePlayer(teamKey, player.id, (p) => ({
                        ...p,
                        armor: parseIntSafe(e.target.value, 50),
                      }))
                    }
                    className="bg-[#16161b] border border-zinc-800 rounded px-1.5 py-1.5 font-numeral font-bold text-zinc-200 focus:outline-none focus:border-zinc-400"
                    title="Armor / Shield"
                  >
                    <option value={0}>0 SH</option>
                    <option value={25}>25 SH</option>
                    <option value={50}>50 SH</option>
                  </select>

                  <select
                    value={player.weaponId ?? ""}
                    onChange={(e) =>
                      updatePlayer(teamKey, player.id, (p) => ({
                        ...p,
                        weaponId: e.target.value || null,
                      }))
                    }
                    className="bg-[#16161b] border border-zinc-800 rounded px-1.5 py-1.5 text-xs font-medium text-white focus:outline-none focus:border-zinc-400 min-w-0"
                    title="Weapon"
                  >
                    <option value="">— None —</option>
                    {weapons.map((w) => (
                      <option key={w.uuid} value={w.uuid}>
                        {w.displayName}
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center bg-[#16161b] border border-zinc-800 rounded px-1.5 py-1.5">
                    <span className="text-[10px] text-zinc-500 mr-0.5">¤</span>
                    <input
                      type="number"
                      min={0}
                      max={9000}
                      step={50}
                      value={player.credits}
                      onChange={(e) =>
                        updatePlayer(teamKey, player.id, (p) => ({
                          ...p,
                          credits: parseIntSafe(e.target.value, 9000),
                        }))
                      }
                      className="w-full bg-transparent font-numeral font-bold text-white text-right focus:outline-none"
                      title="Credits"
                    />
                  </div>

                  <div className="flex items-center justify-between bg-[#16161b] border border-zinc-800 rounded px-1 py-1.5">
                    <input
                      type="number"
                      min={0}
                      max={99}
                      value={player.kills}
                      onChange={(e) =>
                        updatePlayer(teamKey, player.id, (p) => ({
                          ...p,
                          kills: parseIntSafe(e.target.value, 99),
                        }))
                      }
                      className="w-7 text-center bg-transparent font-numeral font-bold text-white focus:outline-none focus:text-zinc-200"
                      title="Kills"
                    />
                    <span className="text-zinc-600">/</span>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      value={player.deaths}
                      onChange={(e) =>
                        updatePlayer(teamKey, player.id, (p) => ({
                          ...p,
                          deaths: parseIntSafe(e.target.value, 99),
                        }))
                      }
                      className="w-7 text-center bg-transparent font-numeral font-bold text-white focus:outline-none focus:text-zinc-200"
                      title="Deaths"
                    />
                    <span className="text-zinc-600">/</span>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      value={player.assists}
                      onChange={(e) =>
                        updatePlayer(teamKey, player.id, (p) => ({
                          ...p,
                          assists: parseIntSafe(e.target.value, 99),
                        }))
                      }
                      className="w-7 text-center bg-transparent font-numeral font-bold text-white focus:outline-none focus:text-zinc-200"
                      title="Assists"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Unified Round Clock + Round Winner Override & Combat Tools */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-3.5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Trophy className="w-4 h-4 text-zinc-300 shrink-0" />
            <span className="font-broadcast font-bold uppercase text-xs tracking-wider text-white">
              Round {inGame.roundNumber}
            </span>

            {scoreStatus && (
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-broadcast font-bold uppercase border ${
                  scoreStatus.tone === "final"
                    ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500/70 text-emerald-300"
                    : scoreStatus.tone === "overtime"
                      ? "bg-amber-950/60 border-amber-500/60 text-amber-300"
                      : "bg-rose-950/60 border-rose-500/60 text-rose-300"
                }`}
              >
                {scoreStatus.label}
              </span>
            )}

            <div className="flex items-center gap-1">
              {WIN_TYPES.map((wt) => (
                <button
                  key={wt.id}
                  type="button"
                  onClick={() => setWinType(wt.id)}
                  className={`px-2 py-1 rounded text-[10px] font-broadcast font-bold uppercase border transition-colors ${
                    winType === wt.id
                      ? "bg-white border-white text-zinc-950"
                      : "bg-[#0c0c0f] border-zinc-800 text-zinc-400 hover:text-white"
                  }`}
                >
                  {wt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={!canLeftWin}
              onClick={() => handleRecordRoundWin("left")}
              className="py-1.5 px-2.5 rounded-lg bg-blue-500/15 border border-blue-500/50 hover:bg-blue-500/25 disabled:opacity-35 disabled:cursor-not-allowed text-blue-200 text-xs font-broadcast font-bold uppercase tracking-wider transition-colors"
              title={
                canLeftWin
                  ? `Record round win for ${leftTeam.name}`
                  : "Match finalized (first to 13, or win by 2 in Overtime)"
              }
            >
              +1 {leftTeam.name}
            </button>

            <button
              type="button"
              disabled={!canRightWin}
              onClick={() => handleRecordRoundWin("right")}
              className="py-1.5 px-2.5 rounded-lg bg-rose-500/15 border border-rose-500/50 hover:bg-rose-500/25 disabled:opacity-35 disabled:cursor-not-allowed text-rose-200 text-xs font-broadcast font-bold uppercase tracking-wider transition-colors"
              title={
                canRightWin
                  ? `Record round win for ${rightTeam.name}`
                  : "Match finalized (first to 13, or win by 2 in Overtime)"
              }
            >
              +1 {rightTeam.name}
            </button>

            <button
              type="button"
              onClick={handleUndoLastRound}
              disabled={inGame.roundHistory.length === 0}
              className="p-1.5 rounded-lg bg-[#16161b] border border-zinc-800 text-zinc-300 hover:text-white disabled:opacity-35 transition-colors"
              title="Undo Last Round"
            >
              <Undo2 className="w-4 h-4" />
            </button>
          </div>

          {/* Round Clock + Quick Combat Utilities */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-[#0c0c0f] border border-zinc-800 rounded-lg px-2.5 py-1">
              <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <button
                type="button"
                onClick={openClockEditor}
                className="font-numeral font-extrabold text-sm text-white hover:text-zinc-200 min-w-[46px] text-center transition-colors"
                title="Click to edit live timer & Buy/Round/Spike durations (Auto-OCR synced to Valorant)"
              >
                {formatBroadcastTimer(
                  liveRemaining,
                  inGame.roundTimer.displayFormat
                )}
              </button>
              <button
                type="button"
                onClick={openClockEditor}
                className={`p-0.5 transition-colors ${
                  editingClock
                    ? "text-white"
                    : "text-zinc-500 hover:text-white"
                }`}
                title="Edit Timer & Phase Durations"
                aria-label="Edit Timer & Phase Durations"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleTimerToggle}
                className="p-0.5 text-zinc-300 hover:text-white transition-colors"
                title={inGame.roundTimer.running ? "Pause Clock" : "Start Clock"}
              >
                {inGame.roundTimer.running ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => handleTimerReset()}
                className="p-0.5 text-zinc-400 hover:text-white transition-colors"
                title="Reset Round Clock"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleReviveAll}
              className="px-2.5 py-1.5 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-zinc-500 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Revive All
            </button>

            <button
              type="button"
              onClick={handleFullBuyAll}
              className="px-2.5 py-1.5 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-zinc-500 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1.5 transition-colors"
            >
              <Shield className="w-3.5 h-3.5" />
              Full Buy
            </button>
          </div>
        </div>

        {/* Inline Editable Live Clock & Phase Durations (Auto-OCR Primary + Manual Override) */}
        {editingClock && (
          <form
            onSubmit={handleApplyClockAndDurations}
            className="pt-2.5 border-t border-zinc-800/80 flex flex-wrap items-end justify-between gap-2.5 text-xs"
          >
            <div className="flex flex-wrap items-end gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Live Clock (MM:SS)
                </span>
                <input
                  type="text"
                  value={clockInput}
                  onChange={(e) => setClockInput(e.target.value)}
                  placeholder="01:40"
                  className="w-24 px-2.5 py-1.5 rounded-lg bg-[#0c0c0f] border border-zinc-700 focus:border-white font-mono text-xs text-white focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Buy (sec)
                </span>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={buyDurInput}
                  onChange={(e) => setBuyDurInput(e.target.value)}
                  className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0c0c0f] border border-zinc-700 focus:border-white font-mono text-xs text-white focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Round (sec)
                </span>
                <input
                  type="number"
                  min={10}
                  max={600}
                  value={combatDurInput}
                  onChange={(e) => setCombatDurInput(e.target.value)}
                  className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0c0c0f] border border-zinc-700 focus:border-white font-mono text-xs text-white focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Spike (sec)
                </span>
                <input
                  type="number"
                  min={10}
                  max={120}
                  value={spikeDurInput}
                  onChange={(e) => setSpikeDurInput(e.target.value)}
                  className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0c0c0f] border border-zinc-700 focus:border-white font-mono text-xs text-white focus:outline-none"
                />
              </label>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-zinc-500 hidden sm:inline mr-1">
                Auto-synced directly from Valorant OCR when running
              </span>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 font-broadcast font-bold uppercase text-[11px] tracking-wider flex items-center gap-1 transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                Apply
              </button>
              <button
                type="button"
                onClick={() => setEditingClock(false)}
                className="p-1.5 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-zinc-500 text-zinc-400 hover:text-white transition-colors"
                aria-label="Close timer editor"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 1B. Live Broadcast Graphic Triggers (Tactical Timeout 2×, ACE, Round Win) */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-3.5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="w-4 h-4 text-zinc-300 shrink-0" />
            <span className="font-broadcast font-bold uppercase text-xs tracking-wider text-white">
              In-Game Broadcast Banners (Timeout • ACE • Round Win)
            </span>
            {!isInGameLiveOn && (
              <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-400 text-[10px] font-mono uppercase">
                In-Game Live Only
              </span>
            )}
            {liveBanner && (
              <span className="px-2 py-0.5 rounded bg-gradient-to-b from-[#063321] to-[#042115] border border-emerald-500 text-emerald-300 text-[10px] font-broadcast font-bold uppercase tracking-wider">
                ON AIR:{" "}
                {liveBanner.type === "timeout"
                  ? "TIMEOUT"
                  : liveBanner.type === "ace"
                    ? "ACE"
                    : "ROUND WIN"}{" "}
                • {liveBanner.team === "left" ? leftTag : rightTag}
                {liveBannerRemainingSec !== null
                  ? ` (${liveBannerRemainingSec}s)`
                  : ""}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {liveBanner && (
              <button
                type="button"
                onClick={handleDismissBanner}
                className="px-2.5 py-1 rounded-lg bg-[#161214] border border-rose-500/40 hover:border-rose-400 text-rose-300 hover:text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
              >
                <EyeOff className="w-3.5 h-3.5" />
                Hide Banner
              </button>
            )}
            <button
              type="button"
              onClick={handleResetTimeouts}
              className="px-2.5 py-1 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-zinc-500 text-zinc-300 hover:text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
              title="Reset both teams back to 2/2 Tactical Timeouts"
            >
              <RotateCcw className="w-3 h-3" />
              Reset TO (2/2)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5">
          {/* Column 1: Tactical Timeouts (2 per Team) */}
          <div className="rounded-lg bg-[#0c0c0f] border border-zinc-800/90 p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between text-[10px] font-broadcast font-bold uppercase tracking-wider text-zinc-400">
              <span className="flex items-center gap-1.5">
                <Timer className="w-3.5 h-3.5 text-zinc-300" />
                Tactical Timeout (2× / Team)
              </span>
              <span className="font-mono text-zinc-500">60s</span>
            </div>

            <div className="flex flex-col gap-1.5">
              {(
                [
                  {
                    side: "left" as const,
                    tag: leftTag,
                    color: theme.teamLeftBar,
                    rem: leftTimeouts,
                  },
                  {
                    side: "right" as const,
                    tag: rightTag,
                    color: theme.teamRightBar,
                    rem: rightTimeouts,
                  },
                ] as const
              ).map((item) => {
                const isActive =
                  liveBanner?.type === "timeout" && liveBanner.team === item.side;
                return (
                  <div
                    key={`to-row-${item.side}`}
                    className="flex items-center gap-1.5"
                  >
                    <button
                      type="button"
                      disabled={!isInGameLiveOn || (!isActive && item.rem <= 0)}
                      onClick={() => handleCallTimeout(item.side)}
                      className={`flex-1 px-2.5 py-1.5 rounded-lg border text-xs font-broadcast font-bold uppercase tracking-wider flex items-center justify-between gap-2 transition-all disabled:opacity-35 disabled:cursor-not-allowed ${
                        isActive
                          ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.2)]"
                          : "bg-[#16161b] border-zinc-800 hover:border-zinc-500 text-zinc-100"
                      }`}
                      title={
                        !isInGameLiveOn
                          ? "Switch OBS Master HUD Output to In-Game Live to trigger banners"
                          : isActive
                            ? `End ${item.tag} Timeout`
                            : item.rem > 0
                              ? `Call 60s Tactical Timeout for ${item.tag} (${item.rem}/2 left)`
                              : `${item.tag} has 0 timeouts remaining`
                      }
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <span
                          className="w-2 h-3.5 rounded-sm shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        {isActive ? `End TO • ${item.tag}` : `Timeout • ${item.tag}`}
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        {[0, 1].map((pip) => (
                          <span
                            key={`pip-${item.side}-${pip}`}
                            className={`w-2 h-2 rounded-full ${
                              pip < item.rem ? "bg-white" : "bg-zinc-700"
                            }`}
                          />
                        ))}
                        <span className="font-mono text-[10px] text-zinc-400 ml-0.5">
                          {item.rem}/2
                        </span>
                      </span>
                    </button>

                    <div className="flex items-center rounded-lg bg-[#16161b] border border-zinc-800 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleAdjustTimeouts(item.side, -1)}
                        disabled={item.rem <= 0}
                        className="p-1.5 text-zinc-400 hover:text-white disabled:opacity-25 transition-colors"
                        title={`Decrease ${item.tag} remaining timeouts`}
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAdjustTimeouts(item.side, 1)}
                        disabled={item.rem >= 2}
                        className="p-1.5 text-zinc-400 hover:text-white disabled:opacity-25 transition-colors"
                        title={`Refund +1 timeout for ${item.tag}`}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Column 2: ACE Banner Triggers */}
          <div className="rounded-lg bg-[#0c0c0f] border border-zinc-800/90 p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between text-[10px] font-broadcast font-bold uppercase tracking-wider text-zinc-400">
              <span className="flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                ACE Overlay Banner
              </span>
              <span className="font-mono text-zinc-500">5.5s</span>
            </div>

            <div className="flex flex-col gap-1.5">
              {(
                [
                  {
                    side: "left" as const,
                    tag: leftTag,
                    sidePos: leftTeam.side,
                    color: theme.teamLeftBar,
                  },
                  {
                    side: "right" as const,
                    tag: rightTag,
                    sidePos: rightTeam.side,
                    color: theme.teamRightBar,
                  },
                ] as const
              ).map((item) => {
                const isActive =
                  liveBanner?.type === "ace" && liveBanner.team === item.side;
                return (
                  <button
                    key={`ace-btn-${item.side}`}
                    type="button"
                    disabled={!isInGameLiveOn}
                    onClick={() => handleTriggerCelebration("ace", item.side)}
                    className={`w-full px-3 py-1.5 rounded-lg border text-xs font-broadcast font-bold uppercase tracking-wider flex items-center justify-between gap-2 transition-all disabled:opacity-35 disabled:cursor-not-allowed ${
                      isActive
                        ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.2)]"
                        : "bg-[#16161b] border-zinc-800 hover:border-zinc-500 text-zinc-100"
                    }`}
                    title={
                      isInGameLiveOn
                        ? `Play ACE overlay banner for ${item.tag} (${item.sidePos})`
                        : "Switch OBS Master HUD Output to In-Game Live to trigger banners"
                    }
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span
                        className="w-2 h-3.5 rounded-sm shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      ACE • {item.tag}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                      {item.sidePos}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Column 3: Round Win Banner Triggers */}
          <div className="rounded-lg bg-[#0c0c0f] border border-zinc-800/90 p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between text-[10px] font-broadcast font-bold uppercase tracking-wider text-zinc-400">
              <span className="flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5 text-zinc-300" />
                Round Win (+1 Pt)
              </span>
              <span className="font-mono text-zinc-500">4.8s</span>
            </div>

            <div className="flex flex-col gap-1.5">
              {(
                [
                  {
                    side: "left" as const,
                    tag: leftTag,
                    sidePos: leftTeam.side,
                    color: theme.teamLeftBar,
                  },
                  {
                    side: "right" as const,
                    tag: rightTag,
                    sidePos: rightTeam.side,
                    color: theme.teamRightBar,
                  },
                ] as const
              ).map((item) => {
                const isActive =
                  liveBanner?.type === "round-win" &&
                  liveBanner.team === item.side;
                return (
                  <button
                    key={`rw-btn-${item.side}`}
                    type="button"
                    disabled={!isInGameLiveOn}
                    onClick={() =>
                      handleTriggerCelebration("round-win", item.side)
                    }
                    className={`w-full px-3 py-1.5 rounded-lg border text-xs font-broadcast font-bold uppercase tracking-wider flex items-center justify-between gap-2 transition-all disabled:opacity-35 disabled:cursor-not-allowed ${
                      isActive
                        ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.2)]"
                        : "bg-[#16161b] border-zinc-800 hover:border-zinc-500 text-zinc-100"
                    }`}
                    title={
                      isInGameLiveOn
                        ? `Award +1 point & play ROUND WIN banner for ${item.tag} (${item.sidePos}) — TAB OCR auto-detects Kill/Defuse/Plant/Time`
                        : "Switch OBS Master HUD Output to In-Game Live to trigger banners"
                    }
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span
                        className="w-2 h-3.5 rounded-sm shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      Round Win • {item.tag}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                      {item.sidePos}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 2. Interactive Visual Round History Timeline */}
      {(() => {
        const historyMap = new Map(
          inGame.roundHistory.map((h) => [h.roundNumber, h])
        );
        const totalRoundsShown = Math.max(
          leftTeam.matchScore + rightTeam.matchScore,
          inGame.roundHistory.reduce((mx, h) => Math.max(mx, h.roundNumber), 0)
        );
        const roundNums =
          totalRoundsShown > 0
            ? Array.from({ length: totalRoundsShown }, (_, idx) => idx + 1)
            : [];
        const selectedEntry =
          editingRound !== null ? historyMap.get(editingRound) ?? null : null;

        return (
          <div className="bg-[#111114] border border-zinc-800 rounded-xl p-3.5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Pencil className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span className="font-broadcast font-bold uppercase text-xs tracking-wider text-white">
                  Round History Timeline
                </span>
                <span className="text-[11px] text-zinc-400">
                  Click any round to fix Win Type (Elim / Detonate / Defuse / Time) without rollback
                </span>
              </div>
              {totalRoundsShown > 24 && (
                <span className="px-2 py-0.5 rounded bg-amber-950/60 border border-amber-500/50 text-[10px] font-broadcast font-bold uppercase text-amber-300">
                  Buy Phase OBS shows compact 2-round OT set
                </span>
              )}
            </div>

            {roundNums.length > 0 ? (
              <div className="flex items-stretch bg-[#0c0c0f] border border-zinc-800 rounded-lg p-2 overflow-hidden">
                {/* Pinned Left Team Names Column */}
                <div className="w-[116px] sm:w-[138px] pr-2.5 border-r border-zinc-800 flex flex-col justify-end shrink-0">
                  <div className="h-[18px]" />
                  <div className="h-[30px] flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-[3px] h-[20px] rounded-full shrink-0"
                      style={{ backgroundColor: theme.teamLeftBar }}
                    />
                    <TeamLogoDisplay
                      logoUrl={leftTeam.logoUrl}
                      teamName={leftTeam.name}
                      accentColor={theme.teamLeftBar}
                      sizeClass="w-5 h-5"
                    />
                    <span className="font-broadcast font-bold uppercase text-xs text-white truncate">
                      {leftTeam.name}
                    </span>
                  </div>
                  <div className="my-[3px] h-[1px] bg-zinc-800" />
                  <div className="h-[30px] flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-[3px] h-[20px] rounded-full shrink-0"
                      style={{ backgroundColor: theme.teamRightBar }}
                    />
                    <TeamLogoDisplay
                      logoUrl={rightTeam.logoUrl}
                      teamName={rightTeam.name}
                      accentColor={theme.teamRightBar}
                      sizeClass="w-5 h-5"
                    />
                    <span className="font-broadcast font-bold uppercase text-xs text-white truncate">
                      {rightTeam.name}
                    </span>
                  </div>
                </div>

                {/* Scrollable Clickable Rounds Strip */}
                <div className="flex-1 overflow-x-auto pl-2.5 pb-1">
                  <div className="flex items-end gap-[4px] min-w-max">
                    {roundNums.map((rNum) => {
                      const entry = historyMap.get(rNum);
                      const isHalfBreak = rNum === 13;
                      const isOtStart = rNum === 25;
                      const isSelected = editingRound === rNum;
                      const leftWon = entry?.winner === "left";
                      const rightWon = entry?.winner === "right";

                      return (
                        <React.Fragment key={`ed-r-${rNum}`}>
                          {isHalfBreak && (
                            <div className="w-[1px] h-[64px] bg-zinc-700 mx-1 self-end" />
                          )}
                          {isOtStart && (
                            <div className="h-[64px] px-1.5 mx-1 rounded bg-amber-500/10 border border-amber-500/40 flex items-center justify-center self-end">
                              <span className="font-broadcast font-bold text-[10px] tracking-wider text-amber-300">
                                OT
                              </span>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setEditingRound(isSelected ? null : rNum)
                            }
                            className={`flex flex-col items-center rounded p-0.5 transition-all ${
                              isSelected
                                ? "ring-2 ring-white bg-white/10"
                                : "hover:bg-white/5"
                            }`}
                            title={
                              entry
                                ? `Round ${rNum}: ${
                                    entry.winner === "left"
                                      ? leftTeam.name
                                      : rightTeam.name
                                  } (${entry.winType.toUpperCase()}) — Click to edit`
                                : `Round ${rNum} — Click to set winner & win type`
                            }
                          >
                            <span
                              className={`h-[16px] text-[10px] font-numeral font-bold leading-none flex items-center ${
                                isSelected ? "text-white" : "text-zinc-500"
                              }`}
                            >
                              {String(rNum).padStart(2, "0")}
                            </span>

                            {/* Top Cell (Left Team) */}
                            <div
                              className="w-[30px] h-[28px] rounded-[2px] border flex items-center justify-center"
                              style={{
                                borderColor: leftWon
                                  ? `${theme.teamLeftBar}66`
                                  : "rgba(255,255,255,0.08)",
                                backgroundColor: leftWon
                                  ? `${theme.teamLeftBar}1c`
                                  : "rgba(255,255,255,0.02)",
                              }}
                            >
                              {leftWon && entry && (
                                <RoundWinGlyph
                                  winType={entry.winType}
                                  color={theme.teamLeftBar}
                                  sizeClass="w-[18px] h-[18px]"
                                />
                              )}
                            </div>

                            {/* Bottom Cell (Right Team) */}
                            <div
                              className="mt-[4px] w-[30px] h-[28px] rounded-[2px] border flex items-center justify-center"
                              style={{
                                borderColor: rightWon
                                  ? `${theme.teamRightBar}66`
                                  : "rgba(255,255,255,0.08)",
                                backgroundColor: rightWon
                                  ? `${theme.teamRightBar}1c`
                                  : "rgba(255,255,255,0.02)",
                              }}
                            >
                              {rightWon && entry && (
                                <RoundWinGlyph
                                  winType={entry.winType}
                                  color={theme.teamRightBar}
                                  sizeClass="w-[18px] h-[18px]"
                                />
                              )}
                            </div>
                          </button>
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-xs text-zinc-500 bg-[#0c0c0f] border border-zinc-800 rounded-lg px-3 py-2.5">
                No completed rounds yet — rounds appear automatically from OCR or +1 buttons, and any round can be clicked to edit directly.
              </div>
            )}

            {/* Inline Zero-Rollback Round Editor Bar */}
            {editingRound !== null && (
              <div className="bg-[#16161b] border border-zinc-700 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="px-2 py-0.5 rounded bg-white text-zinc-950 font-broadcast font-bold uppercase text-xs">
                    Edit R{String(editingRound).padStart(2, "0")}
                  </span>

                  {/* Winner Switch */}
                  <div className="flex items-center gap-1 bg-[#0c0c0f] border border-zinc-800 rounded-lg p-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        handleEditRoundEntry(editingRound, { winner: "left" })
                      }
                      className={`px-2.5 py-1 rounded text-[11px] font-broadcast font-bold uppercase transition-colors ${
                        (selectedEntry?.winner ?? "left") === "left"
                          ? "bg-blue-600 text-white"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      {leftTeam.name}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleEditRoundEntry(editingRound, { winner: "right" })
                      }
                      className={`px-2.5 py-1 rounded text-[11px] font-broadcast font-bold uppercase transition-colors ${
                        selectedEntry?.winner === "right"
                          ? "bg-rose-600 text-white"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      {rightTeam.name}
                    </button>
                  </div>

                  {/* Win Method Selector */}
                  <div className="flex flex-wrap items-center gap-1">
                    {WIN_TYPES.map((wt) => {
                      const active = (selectedEntry?.winType ?? "elim") === wt.id;
                      const glyphColor = active
                        ? "#09090b"
                        : (selectedEntry?.winner ?? "left") === "left"
                          ? theme.teamLeftBar
                          : theme.teamRightBar;
                      return (
                        <button
                          key={`ed-wt-${wt.id}`}
                          type="button"
                          onClick={() =>
                            handleEditRoundEntry(editingRound, {
                              winType: wt.id,
                            })
                          }
                          className={`px-2.5 py-1 rounded-md text-[11px] font-broadcast font-bold uppercase flex items-center gap-1.5 border transition-colors ${
                            active
                              ? "bg-white border-white text-zinc-950"
                              : "bg-[#0c0c0f] border-zinc-800 text-zinc-300 hover:border-zinc-500 hover:text-white"
                          }`}
                        >
                          <RoundWinGlyph
                            winType={wt.id}
                            color={glyphColor}
                            sizeClass="w-3.5 h-3.5"
                          />
                          <span>{wt.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Optional Post-Plant Flag for Elim Rounds */}
                  {(selectedEntry?.winType ?? "elim") === "elim" && (
                    <button
                      type="button"
                      onClick={() => {
                        const curWinner = selectedEntry?.winner ?? "left";
                        const wasPlanted = Boolean(selectedEntry?.spikePlantedBy);
                        handleEditRoundEntry(editingRound, {
                          spikePlantedBy: wasPlanted ? null : curWinner,
                        });
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-broadcast font-bold uppercase border flex items-center gap-1 transition-colors ${
                        selectedEntry?.spikePlantedBy
                          ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500 text-emerald-300"
                          : "bg-[#0c0c0f] border-zinc-800 text-zinc-400 hover:text-white"
                      }`}
                      title="Mark if Spike was planted during this Elim round (for After Match Post-Plants count)"
                    >
                      {selectedEntry?.spikePlantedBy && (
                        <Check className="w-3 h-3" />
                      )}
                      <span>
                        {selectedEntry?.spikePlantedBy
                          ? "Post-Plant: Yes"
                          : "Post-Plant: No"}
                      </span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setEditingRound(null)}
                  className="px-2.5 py-1 rounded-md bg-[#0c0c0f] border border-zinc-700 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                  Done
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* 2. Responsive Team Combat Override Grid */}
      <div className="grid grid-cols-1 2xl:grid-cols-2 gap-4">
        {renderTeamCombatPanel("leftTeam", state.theme.teamLeftBar)}
        {renderTeamCombatPanel("rightTeam", state.theme.teamRightBar)}
      </div>
    </div>
  );
}
