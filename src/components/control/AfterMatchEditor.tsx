"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Crown,
  Database,
  History,
  Map as MapIcon,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  Zap,
} from "lucide-react";
import type {
  MatchResultOverride,
  MatchSummary,
  OverlayState,
  PlayerSlot,
  TeamState,
  ValorantAgent,
  ValorantMap,
} from "@/types/overlay";
import {
  getActivePlayers,
  resolveAfterMatchRoster,
  resolveMatchObjectives,
  resolveTeamResult,
} from "@/lib/stats";
import { evaluateNextMatchFlow } from "@/lib/map-veto";
import { AgentPickerModal } from "./AgentPickerModal";

interface AfterMatchEditorProps {
  liveState: OverlayState;
  agents: ValorantAgent[];
  maps: ValorantMap[];
  agentsById: Map<string, ValorantAgent>;
  onCommit: (next: OverlayState) => void;
  onDraftChange?: (draft: OverlayState) => void;
  onNavigateTab?: (tab: "setup" | "map-veto" | "agent-pick" | "history") => void;
}

interface PickerTarget {
  teamKey: "leftTeam" | "rightTeam";
  playerId: string;
}

export function AfterMatchEditor({
  liveState,
  agents,
  maps,
  agentsById,
  onCommit,
  onDraftChange,
  onNavigateTab,
}: AfterMatchEditorProps) {
  const [draft, setDraft] = useState<OverlayState>(liveState);
  const [instantLive, setInstantLive] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [justPushed, setJustPushed] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [dbBusy, setDbBusy] = useState(false);
  const [flowBusy, setFlowBusy] = useState(false);

  const flowInfo = useMemo(() => evaluateNextMatchFlow(liveState), [liveState]);

  const handleAdvanceFlow = async (
    action: "next-map" | "finish-and-reset",
    keepTeams = false
  ) => {
    setFlowBusy(true);
    try {
      if (dirty) {
        await onCommit(draft);
        setDirty(false);
      }
      const res = await fetch("/api/matches/advance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, keepTeams }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          nextTab?: "setup" | "map-veto" | "agent-pick";
          matches?: MatchSummary[];
        };
        if (data.matches) setMatches(data.matches);
        if (data.nextTab) {
          onNavigateTab?.(data.nextTab);
        }
      }
    } finally {
      setFlowBusy(false);
    }
  };

  const loadMatches = async () => {
    try {
      const res = await fetch("/api/matches", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { matches?: MatchSummary[] };
        setMatches(data.matches ?? []);
      }
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    loadMatches();
  }, [liveState.activeMatchId]);

  const handleSaveCurrentToDb = async () => {
    setDbBusy(true);
    try {
      if (dirty) {
        onCommit(draft);
        setDirty(false);
      }
      const res = await fetch("/api/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: "manual", activate: true }),
      });
      if (res.ok) {
        const data = (await res.json()) as { matches?: MatchSummary[] };
        if (data.matches) setMatches(data.matches);
      }
    } finally {
      setDbBusy(false);
    }
  };

  const handleActivateDbMatch = async (id: number) => {
    setDbBusy(true);
    try {
      await fetch(`/api/matches/${id}`, { method: "POST" });
      setDirty(false);
    } finally {
      setDbBusy(false);
    }
  };

  const handleDeleteDbMatch = async (id: number) => {
    setDbBusy(true);
    try {
      const res = await fetch(`/api/matches/${id}`, { method: "DELETE" });
      if (res.ok) {
        const data = (await res.json()) as { matches?: MatchSummary[] };
        if (data.matches) setMatches(data.matches);
      }
    } finally {
      setDbBusy(false);
    }
  };

  useEffect(() => {
    if (!dirty) {
      setDraft(liveState);
    }
  }, [liveState, dirty]);

  useEffect(() => {
    onDraftChange?.(draft);
  }, [draft, onDraftChange]);

  const applyDraft = (updater: (current: OverlayState) => OverlayState) => {
    setDraft((prev) => {
      const next = updater(prev);
      if (instantLive) {
        onCommit(next);
        setDirty(false);
      } else {
        setDirty(true);
      }
      return next;
    });
  };

  const handlePushLive = () => {
    onCommit(draft);
    setDirty(false);
    setJustPushed(true);
    setTimeout(() => setJustPushed(false), 1800);
  };

  const handleDiscard = () => {
    setDraft(liveState);
    setDirty(false);
  };

  const updateTeam = (
    teamKey: "leftTeam" | "rightTeam",
    updater: (team: TeamState) => TeamState
  ) => {
    applyDraft((curr) => ({
      ...curr,
      [teamKey]: updater(curr[teamKey]),
    }));
  };

  const updatePlayer = (
    teamKey: "leftTeam" | "rightTeam",
    playerId: string,
    updater: (player: PlayerSlot) => PlayerSlot
  ) => {
    updateTeam(teamKey, (team) => ({
      ...team,
      players: team.players.map((p) => (p.id === playerId ? updater(p) : p)),
    }));
  };

  const leftResolved = useMemo(
    () => resolveAfterMatchRoster(draft.leftTeam, draft.autoSortAfterMatch),
    [draft.leftTeam, draft.autoSortAfterMatch]
  );
  const rightResolved = useMemo(
    () => resolveAfterMatchRoster(draft.rightTeam, draft.autoSortAfterMatch),
    [draft.rightTeam, draft.autoSortAfterMatch]
  );

  const leftResult = resolveTeamResult(draft.leftTeam, draft.rightTeam);
  const rightResult = resolveTeamResult(draft.rightTeam, draft.leftTeam);
  const objectives = useMemo(
    () =>
      resolveMatchObjectives(
        draft.leftTeam,
        draft.rightTeam,
        draft.inGame.roundHistory
      ),
    [draft.leftTeam, draft.rightTeam, draft.inGame.roundHistory]
  );
  const hasObjectivesOverride =
    objectives.left.isOverridden || objectives.right.isOverridden;

  const handleResetObjectivesAuto = () => {
    applyDraft((curr) => ({
      ...curr,
      leftTeam: {
        ...curr.leftTeam,
        postPlantWinsOverride: null,
        postPlantTotalOverride: null,
        defusesOverride: null,
      },
      rightTeam: {
        ...curr.rightTeam,
        postPlantWinsOverride: null,
        postPlantTotalOverride: null,
        defusesOverride: null,
      },
    }));
  };

  const activeTeam = pickerTarget ? draft[pickerTarget.teamKey] : null;
  const activePlayer =
    activeTeam && pickerTarget
      ? activeTeam.players.find((p) => p.id === pickerTarget.playerId) ?? null
      : null;

  const parseIntSafe = (val: string) => {
    const parsed = parseInt(val, 10);
    return Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
  };

  const renderTeamStats = (
    teamKey: "leftTeam" | "rightTeam",
    accentHex: string,
    mvpId: string,
    resolvedResult: string
  ) => {
    const team = draft[teamKey];
    return (
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-3.5 sm:p-4 flex flex-col gap-3">
        {/* Clean Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-zinc-800/80">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-2.5 h-6 rounded-full shrink-0"
              style={{ backgroundColor: accentHex }}
            />
            <span className="font-broadcast font-bold uppercase text-base text-white truncate">
              {team.name}
            </span>
            <span className="font-numeral font-extrabold text-lg text-white px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800">
              {team.matchScore}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs font-broadcast font-bold uppercase text-zinc-300">
              {resolvedResult}
            </span>
            <select
              value={team.resultOverride}
              onChange={(e) =>
                updateTeam(teamKey, (t) => ({
                  ...t,
                  resultOverride: e.target.value as MatchResultOverride,
                }))
              }
              className="bg-[#0c0c0f] border border-zinc-800 rounded px-2 py-1 text-[11px] uppercase text-zinc-300 focus:outline-none focus:border-zinc-400"
              title="Override WIN / LOSS badge"
            >
              <option value="auto">Auto</option>
              <option value="WIN">WIN</option>
              <option value="LOSS">LOSS</option>
              <option value="DRAW">DRAW</option>
            </select>
          </div>
        </div>

        {/* Desktop Column Labels */}
        <div className="hidden sm:grid grid-cols-[40px_1fr_132px_60px_48px_30px] gap-2 px-1.5 text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
          <span>Agent</span>
          <span>Player</span>
          <span className="text-center">K / D / A</span>
          <span className="text-center">ACS</span>
          <span className="text-center">FK</span>
          <span className="text-center">MVP</span>
        </div>

        {/* Responsive Player Stat Rows */}
        <div className="flex flex-col gap-2">
          {getActivePlayers(team).map((player) => {
            const agent = player.agentId
              ? agentsById.get(player.agentId)
              : undefined;
            const isMvp = player.id === mvpId;
            const isManualMvp = team.mvpOverridePlayerId === player.id;

            return (
              <div
                key={player.id}
                className={`p-2 rounded-lg border transition-colors flex flex-col sm:grid sm:grid-cols-[40px_1fr_132px_60px_48px_30px] gap-2 sm:items-center ${
                  isMvp
                    ? "bg-[#18181f] border-zinc-600"
                    : "bg-[#0c0c0f] border-zinc-800/90"
                }`}
              >
                {/* Mobile Top Row */}
                <div className="flex items-center gap-2.5 sm:contents">
                  <button
                    type="button"
                    onClick={() =>
                      setPickerTarget({ teamKey, playerId: player.id })
                    }
                    className="w-10 h-10 rounded-md overflow-hidden bg-zinc-900 border border-zinc-800 hover:border-zinc-400 shrink-0"
                    title="Click to change agent"
                  >
                    {agent ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={agent.displayIcon}
                        alt={agent.displayName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-[9px] text-zinc-500">N/A</span>
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-broadcast font-bold uppercase text-white truncate">
                      {player.name}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-broadcast uppercase text-zinc-400 truncate">
                        {agent?.displayName ?? "Unpicked"}
                      </span>
                      {isMvp && (
                        <span className="px-1.5 rounded text-[9px] font-broadcast font-bold uppercase bg-white text-zinc-950">
                          MVP
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Numeric Stat Inputs */}
                <div className="grid grid-cols-[1fr_58px_46px_28px] sm:contents gap-1.5 items-center">
                  {/* K / D / A */}
                  <div className="flex items-center justify-center gap-0.5 bg-[#16161b] border border-zinc-800 rounded-md px-1.5 py-1 min-w-0">
                    <input
                      type="number"
                      min={0}
                      max={99}
                      value={player.kills}
                      onChange={(e) =>
                        updatePlayer(teamKey, player.id, (p) => ({
                          ...p,
                          kills: parseIntSafe(e.target.value),
                        }))
                      }
                      className="flex-1 min-w-0 w-8 text-center bg-transparent font-numeral font-bold text-sm text-white focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      aria-label={`${player.name} kills`}
                    />
                    <span className="text-zinc-600 text-xs font-bold shrink-0">/</span>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      value={player.deaths}
                      onChange={(e) =>
                        updatePlayer(teamKey, player.id, (p) => ({
                          ...p,
                          deaths: parseIntSafe(e.target.value),
                        }))
                      }
                      className="flex-1 min-w-0 w-8 text-center bg-transparent font-numeral font-bold text-sm text-white focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      aria-label={`${player.name} deaths`}
                    />
                    <span className="text-zinc-600 text-xs font-bold shrink-0">/</span>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      value={player.assists}
                      onChange={(e) =>
                        updatePlayer(teamKey, player.id, (p) => ({
                          ...p,
                          assists: parseIntSafe(e.target.value),
                        }))
                      }
                      className="flex-1 min-w-0 w-8 text-center bg-transparent font-numeral font-bold text-sm text-white focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      aria-label={`${player.name} assists`}
                    />
                  </div>

                  {/* ACS */}
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={player.acs}
                    onChange={(e) =>
                      updatePlayer(teamKey, player.id, (p) => ({
                        ...p,
                        acs: parseIntSafe(e.target.value),
                      }))
                    }
                    className="w-full text-center bg-[#16161b] border border-zinc-800 rounded-md py-1 font-numeral font-bold text-sm text-white focus:outline-none focus:border-zinc-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    aria-label={`${player.name} ACS`}
                    title="ACS"
                  />

                  {/* First Kills */}
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={player.firstKills}
                    onChange={(e) =>
                      updatePlayer(teamKey, player.id, (p) => ({
                        ...p,
                        firstKills: parseIntSafe(e.target.value),
                      }))
                    }
                    className={`w-full text-center rounded-md py-1 font-numeral font-bold text-sm focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                      isMvp
                        ? "bg-zinc-800 border border-zinc-500 text-white"
                        : "bg-[#16161b] border border-zinc-800 text-zinc-400 focus:border-zinc-400 focus:text-white"
                    }`}
                    title="First Kills (MVP highlight)"
                    aria-label={`${player.name} first kills`}
                  />

                  {/* Pin Manual MVP */}
                  <button
                    type="button"
                    onClick={() =>
                      updateTeam(teamKey, (t) => ({
                        ...t,
                        mvpOverridePlayerId:
                          t.mvpOverridePlayerId === player.id
                            ? null
                            : player.id,
                      }))
                    }
                    className={`p-1 flex items-center justify-center transition-colors ${
                      isManualMvp
                        ? "text-amber-400"
                        : isMvp
                          ? "text-white hover:text-amber-300"
                          : "text-zinc-600 hover:text-zinc-300"
                    }`}
                    title={
                      isManualMvp
                        ? "Manual MVP pinned (click to restore Auto-MVP)"
                        : "Pin as MVP manually"
                    }
                  >
                    <Crown className="w-4 h-4" />
                  </button>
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
      {/* 0. SMART TOURNAMENT FLOW: SAVE & ADVANCE TO NEXT MAP (BO3/BO5) OR FRESH MATCH RESET */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-white text-zinc-950 font-broadcast font-bold uppercase text-[10px] tracking-wider">
              BO{liveState.bestOf} • MAP {flowInfo.currentMapNumber}
            </span>
            <span className="font-broadcast font-bold uppercase text-sm tracking-wider text-white">
              {flowInfo.mode === "next-map"
                ? `Series Continues (${liveState.leftTeam.name} ${flowInfo.projectedLeftSeries}–${flowInfo.projectedRightSeries} ${liveState.rightTeam.name})`
                : liveState.bestOf === 1
                  ? "BO1 Match Complete — Ready for Next Match"
                  : `Series Decided (${liveState.leftTeam.name} ${flowInfo.projectedLeftSeries}–${flowInfo.projectedRightSeries} ${liveState.rightTeam.name})`}
            </span>
          </div>
          <p className="text-[11px] text-zinc-400">
            {flowInfo.mode === "next-map"
              ? `Saves Map ${flowInfo.currentMapNumber} to History, updates Series Score, loads Map ${flowInfo.nextMapNumber} & sides from Map Veto, and resets agents/stats fresh for Draft Pick.`
              : "Saves this match to History, resets teams/veto/agents/scores fresh (keeping your Event & Sponsors), and returns to 1. Setup."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {flowInfo.mode === "next-map" ? (
            <>
              <button
                type="button"
                disabled={flowBusy}
                onClick={() => handleAdvanceFlow("next-map")}
                className="px-4 py-2 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-50 text-zinc-950 font-broadcast font-bold uppercase text-xs tracking-wider flex items-center gap-1.5 transition-colors"
              >
                <span>
                  {flowBusy
                    ? "Advancing..."
                    : `Save & Start Map ${flowInfo.nextMapNumber} (Draft Pick)`}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={flowBusy}
                onClick={() => handleAdvanceFlow("finish-and-reset", false)}
                className="px-3 py-2 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-rose-400 disabled:opacity-50 text-zinc-300 hover:text-rose-200 text-xs font-semibold transition-colors"
                title="End this series early and start a completely fresh match from 1. Setup"
              >
                End & New Match
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={flowBusy}
                onClick={() => handleAdvanceFlow("finish-and-reset", false)}
                className="px-4 py-2 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-50 text-zinc-950 font-broadcast font-bold uppercase text-xs tracking-wider flex items-center gap-1.5 transition-colors"
              >
                <span>
                  {flowBusy
                    ? "Saving & Resetting..."
                    : "Save & Start Fresh Match (Setup)"}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={flowBusy}
                onClick={() => handleAdvanceFlow("finish-and-reset", true)}
                className="px-3 py-2 rounded-lg bg-[#16161b] border border-zinc-700 hover:border-zinc-400 disabled:opacity-50 text-zinc-200 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                title="Archive match, keep current Team Names/Logos/Players, and start fresh at 2. Map Veto"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Rematch (Keep Teams)
              </button>
            </>
          )}
        </div>
      </div>

      {/* 1. SQLite Auto Result Database */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Database className="w-4 h-4 text-zinc-300 shrink-0" />
            <div>
              <h3 className="font-broadcast font-bold uppercase text-xs tracking-wider text-white">
                Auto Result Database (SQLite)
              </h3>
              <p className="text-[11px] text-zinc-400">
                Auto-saves final stats when match ends (first to 13, or win by 2 in OT). Edit below only if OCR needs correction.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-lg bg-[#0c0c0f] border border-zinc-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() =>
                  onCommit({ ...liveState, afterMatchMode: "auto-db" })
                }
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                  liveState.afterMatchMode === "auto-db"
                    ? "bg-white text-zinc-950"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Auto DB
              </button>
              <button
                type="button"
                onClick={() =>
                  onCommit({ ...liveState, afterMatchMode: "live" })
                }
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                  liveState.afterMatchMode === "live"
                    ? "bg-white text-zinc-950"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Manual Edit
              </button>
            </div>

            <button
              type="button"
              onClick={handleSaveCurrentToDb}
              disabled={dbBusy}
              className="px-3 py-1.5 rounded-lg bg-[#16161b] border border-zinc-700 hover:border-zinc-400 text-zinc-100 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <History className="w-3.5 h-3.5" />
              Save Snapshot
            </button>

            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab("history")}
                className="px-2.5 py-1.5 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-zinc-500 text-xs font-semibold text-zinc-300 hover:text-white transition-colors"
              >
                Full History →
              </button>
            )}
          </div>
        </div>

        {matches.length > 0 ? (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {matches.map((m) => {
              const isActive =
                liveState.afterMatchMode === "auto-db" &&
                liveState.activeMatchId === m.id;
              return (
                <div
                  key={m.id}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border shrink-0 text-xs transition-all ${
                    isActive
                      ? "bg-gradient-to-b from-[#063321] to-[#042115] border-emerald-500 text-emerald-200 shadow-[0_0_16px_rgba(16,185,129,0.2)]"
                      : "bg-[#0c0c0f] border-zinc-800 text-zinc-300 hover:border-zinc-500"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleActivateDbMatch(m.id)}
                    className="flex items-center gap-2 text-left"
                  >
                    <span className="font-mono text-[10px] text-zinc-400">
                      #{m.id}
                    </span>
                    <span className="font-broadcast font-bold uppercase text-white">
                      {m.mapName}
                    </span>
                    <span className="font-numeral font-bold text-zinc-200">
                      {m.leftTeamName} {m.leftScore}-{m.rightScore}{" "}
                      {m.rightTeamName}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteDbMatch(m.id)}
                    className="p-0.5 text-zinc-500 hover:text-rose-400 transition-colors"
                    title="Delete saved match"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-xs text-zinc-500">
            No archived matches yet — auto-saved when a match ends or click &quot;Save Snapshot&quot;.
          </div>
        )}
      </div>

      {/* 2. After Match Controls & Push Bar */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <MapIcon className="w-4 h-4 text-zinc-400 shrink-0" />
            <select
              value={draft.afterMatchMapId ?? ""}
              onChange={(e) =>
                applyDraft((curr) => ({
                  ...curr,
                  afterMatchMapId: e.target.value || null,
                }))
              }
              className="bg-[#0c0c0f] border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-broadcast font-bold uppercase text-white focus:outline-none focus:border-zinc-400 max-w-[220px]"
            >
              <option value="">
                Follow Map (
                {maps.find((m) => m.uuid === draft.mapId)?.displayName ?? "Map"}
                )
              </option>
              {maps.map((m) => (
                <option key={m.uuid} value={m.uuid}>
                  {m.displayName}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-1.5 text-xs text-zinc-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={draft.autoSortAfterMatch}
              onChange={(e) =>
                applyDraft((curr) => ({
                  ...curr,
                  autoSortAfterMatch: e.target.checked,
                }))
              }
              className="accent-white"
            />
            Auto-Sort & MVP (ACS)
          </label>

          <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={instantLive}
              onChange={(e) => {
                const next = e.target.checked;
                setInstantLive(next);
                if (next && dirty) {
                  onCommit(draft);
                  setDirty(false);
                }
              }}
              className="accent-white"
            />
            <Zap className="w-3.5 h-3.5 text-zinc-400" />
            Instant Sync
          </label>
        </div>

        <div className="flex items-center gap-2">
          {dirty && !instantLive && (
            <button
              type="button"
              onClick={handleDiscard}
              className="px-2.5 py-1.5 rounded-lg bg-[#16161b] border border-zinc-800 text-zinc-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Discard
            </button>
          )}

          {!instantLive && (
            <button
              type="button"
              onClick={handlePushLive}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all ${
                justPushed
                  ? "bg-gradient-to-b from-[#063321] to-[#042115] border-2 border-emerald-500 text-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.22)]"
                  : dirty
                    ? "bg-white text-zinc-950 hover:bg-zinc-200"
                    : "bg-[#16161b] border border-zinc-700 text-zinc-300 hover:text-white"
              }`}
            >
              {justPushed ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  Live on OBS!
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  {dirty ? "Push to OBS*" : "Push to OBS"}
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* 3. Team Objectives (Post Plants & Defuses) */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-3.5 sm:p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-4 h-4 text-zinc-300 shrink-0" />
            <h3 className="font-broadcast font-bold uppercase text-xs tracking-wider text-white">
              Center Box: Post Plants & Defuses
            </h3>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-broadcast font-bold uppercase border ${
                hasObjectivesOverride
                  ? "bg-amber-950/60 border-amber-500/60 text-amber-300"
                  : "bg-zinc-900 border-zinc-700 text-zinc-300"
              }`}
            >
              {hasObjectivesOverride ? "Manual Override" : "Auto from Rounds"}
            </span>
          </div>

          {hasObjectivesOverride && (
            <button
              type="button"
              onClick={handleResetObjectivesAuto}
              className="px-2.5 py-1 rounded-md bg-[#16161b] border border-zinc-700 hover:border-zinc-400 text-[11px] font-semibold text-zinc-300 hover:text-white flex items-center gap-1 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Auto
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(
            [
              {
                key: "leftTeam" as const,
                team: draft.leftTeam,
                accent: draft.theme.teamLeftBar,
                stats: objectives.left,
              },
              {
                key: "rightTeam" as const,
                team: draft.rightTeam,
                accent: draft.theme.teamRightBar,
                stats: objectives.right,
              },
            ] as const
          ).map(({ key, team, accent, stats }) => (
            <div
              key={`obj-${key}`}
              className="bg-[#0c0c0f] border border-zinc-800/90 rounded-lg px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2 h-5 rounded-full shrink-0"
                  style={{ backgroundColor: accent }}
                />
                <span className="font-broadcast font-bold uppercase text-sm text-white truncate max-w-[130px]">
                  {team.name}
                </span>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-broadcast uppercase tracking-wider text-zinc-400">
                    Post Plants
                  </span>
                  <div className="flex items-center gap-0.5 bg-[#16161b] border border-zinc-800 rounded-md px-1 py-1">
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={stats.postPlantWins}
                      onChange={(e) => {
                        const nextWins = parseIntSafe(e.target.value);
                        updateTeam(key, (t) => ({
                          ...t,
                          postPlantWinsOverride: nextWins,
                          postPlantTotalOverride: Math.max(
                            nextWins,
                            t.postPlantTotalOverride ?? stats.postPlantTotal
                          ),
                        }));
                      }}
                      className="w-8 text-center bg-transparent font-numeral font-bold text-sm text-white focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      aria-label={`${team.name} post-plant wins`}
                      title="Post-plant wins"
                    />
                    <span className="text-zinc-600 text-xs font-bold">/</span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={stats.postPlantTotal}
                      onChange={(e) => {
                        const nextTotal = parseIntSafe(e.target.value);
                        updateTeam(key, (t) => ({
                          ...t,
                          postPlantTotalOverride: nextTotal,
                          postPlantWinsOverride: Math.min(
                            nextTotal,
                            t.postPlantWinsOverride ?? stats.postPlantWins
                          ),
                        }));
                      }}
                      className="w-8 text-center bg-transparent font-numeral font-bold text-sm text-white focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      aria-label={`${team.name} total plants`}
                      title="Total spike plants"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-broadcast uppercase tracking-wider text-zinc-400">
                    Defuses
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={stats.defuses}
                    onChange={(e) => {
                      const nextDef = parseIntSafe(e.target.value);
                      updateTeam(key, (t) => ({
                        ...t,
                        defusesOverride: nextDef,
                      }));
                    }}
                    className="w-11 text-center bg-[#16161b] border border-zinc-800 rounded-md py-1 font-numeral font-bold text-sm text-white focus:outline-none focus:border-zinc-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    aria-label={`${team.name} defuses`}
                    title="Total spike defuses"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 4. Player Stat Override Grid */}
      <div className="grid grid-cols-1 2xl:grid-cols-2 gap-4">
        {renderTeamStats(
          "leftTeam",
          draft.theme.teamLeftBar,
          leftResolved.mvp.id,
          leftResult
        )}
        {renderTeamStats(
          "rightTeam",
          draft.theme.teamRightBar,
          rightResolved.mvp.id,
          rightResult
        )}
      </div>

      <AgentPickerModal
        open={Boolean(pickerTarget)}
        playerName={activePlayer?.name ?? ""}
        teamName={activeTeam?.name ?? ""}
        currentAgentId={activePlayer?.agentId ?? null}
        agents={agents}
        defaultDirectLock={true}
        onSelect={(agentId) => {
          if (!pickerTarget) return;
          updatePlayer(pickerTarget.teamKey, pickerTarget.playerId, (p) => ({
            ...p,
            agentId,
            pickStatus: "locked",
            lockedAt: Date.now(),
          }));
        }}
        onClose={() => setPickerTarget(null)}
      />
    </div>
  );
}
