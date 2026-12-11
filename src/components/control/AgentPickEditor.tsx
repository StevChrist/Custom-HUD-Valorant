"use client";

import React, { useState } from "react";
import {
  Lock,
  LockOpen,
  Map as MapIcon,
  RotateCcw,
  Sparkles,
  Trash2,
  User,
} from "lucide-react";
import type {
  OverlayState,
  PlayerSlot,
  TeamState,
  ValorantAgent,
  ValorantMap,
} from "@/types/overlay";
import { getActivePlayers } from "@/lib/stats";
import { AgentPickerModal } from "./AgentPickerModal";

interface AgentPickEditorProps {
  state: OverlayState;
  agents: ValorantAgent[];
  maps: ValorantMap[];
  agentsById: Map<string, ValorantAgent>;
  onCommit: (next: OverlayState) => void;
}

interface PickerTarget {
  teamKey: "leftTeam" | "rightTeam";
  playerId: string;
}

export function AgentPickEditor({
  state,
  agents,
  maps,
  agentsById,
  onCommit,
}: AgentPickEditorProps) {
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
  const [defaultDirectLock, setDefaultDirectLock] = useState(false);

  const updateTeam = (
    teamKey: "leftTeam" | "rightTeam",
    updater: (team: TeamState) => TeamState
  ) => {
    onCommit({
      ...state,
      [teamKey]: updater(state[teamKey]),
    });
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

  const handleLockAllPicked = () => {
    const now = Date.now();
    const lockTeam = (team: TeamState): TeamState => ({
      ...team,
      players: team.players.map((p, idx) =>
        p.agentId
          ? {
              ...p,
              pickStatus: "locked",
              lockedAt: now + idx,
            }
          : p
      ),
    });

    onCommit({
      ...state,
      leftTeam: lockTeam(state.leftTeam),
      rightTeam: lockTeam(state.rightTeam),
    });
  };

  const handleClearAllPicks = () => {
    const clearTeam = (team: TeamState): TeamState => ({
      ...team,
      players: team.players.map((p) => ({
        ...p,
        agentId: null,
        pickStatus: "empty",
        lockedAt: null,
      })),
    });

    onCommit({
      ...state,
      leftTeam: clearTeam(state.leftTeam),
      rightTeam: clearTeam(state.rightTeam),
    });
  };

  const activeTeam = pickerTarget ? state[pickerTarget.teamKey] : null;
  const activePlayer =
    activeTeam && pickerTarget
      ? activeTeam.players.find((p) => p.id === pickerTarget.playerId) ?? null
      : null;

  const usedAgentIds = new Set(
    (activeTeam?.players ?? [])
      .map((p) => p.agentId)
      .filter((id): id is string => Boolean(id))
  );

  const renderTeamColumn = (
    teamKey: "leftTeam" | "rightTeam",
    accentHex: string
  ) => {
    const team = state[teamKey];
    const activePlayers = getActivePlayers(team);

    return (
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-800/80">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-2.5 h-6 rounded-full shrink-0"
              style={{ backgroundColor: accentHex }}
            />
            <span className="font-broadcast font-bold uppercase text-base text-white truncate">
              {team.name}
            </span>
            <span className="text-[11px] font-broadcast font-bold uppercase px-1.5 py-0.5 rounded bg-zinc-800/90 text-zinc-300">
              {team.side}
            </span>
          </div>
          <span className="text-[11px] text-zinc-400 font-semibold shrink-0">
            {activePlayers.filter((p) => p.pickStatus === "locked").length}/
            {activePlayers.length} Locked
          </span>
        </div>

        <div className="flex flex-col gap-2">
          {activePlayers.map((player, index) => {
            const agent = player.agentId
              ? agentsById.get(player.agentId)
              : undefined;
            const isLocked = player.pickStatus === "locked" && Boolean(agent);
            const isPicking = player.pickStatus === "picking" && Boolean(agent);

            return (
              <div
                key={player.id}
                className={`flex flex-wrap sm:flex-nowrap items-center gap-3 p-2 rounded-lg border transition-colors ${
                  isLocked
                    ? "bg-[#121916] border-emerald-500/50"
                    : isPicking
                      ? "bg-[#16161b] border-zinc-600"
                      : "bg-[#0c0c0f] border-zinc-800/90"
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    setPickerTarget({ teamKey, playerId: player.id })
                  }
                  className="relative w-12 h-12 rounded-lg overflow-hidden bg-[#16161b] border border-zinc-800 hover:border-zinc-400 transition-all shrink-0 group"
                  title="Click to pick or override Agent"
                >
                  {agent ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={agent.displayIcon}
                        alt={agent.displayName}
                        className={`w-full h-full object-cover transition-all ${
                          isPicking ? "brightness-75 grayscale-[35%]" : ""
                        }`}
                      />
                      <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center text-[10px] font-bold uppercase text-white transition-opacity">
                        Pick
                      </div>
                    </>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-zinc-500 group-hover:text-white transition-colors">
                      <User className="w-4 h-4" />
                      <span className="text-[9px] uppercase mt-0.5 font-semibold">
                        Pick
                      </span>
                    </div>
                  )}
                </button>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-numeral text-zinc-500 shrink-0">
                      P{index + 1}
                    </span>
                    <span className="text-sm font-broadcast font-bold uppercase text-white truncate">
                      {player.name || `Player ${index + 1}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setPickerTarget({ teamKey, playerId: player.id })
                      }
                      className="text-xs font-broadcast font-semibold uppercase tracking-wider text-zinc-300 hover:text-white hover:underline truncate"
                    >
                      {agent ? agent.displayName : "Select agent..."}
                    </button>
                    {agent && (
                      <span
                        className={`text-[10px] uppercase tracking-wider font-semibold ${
                          isLocked ? "text-emerald-400" : "text-amber-300"
                        }`}
                      >
                        • {isLocked ? "Locked" : "Picking"}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                  {agent && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          updatePlayer(teamKey, player.id, (p) =>
                            p.pickStatus === "locked"
                              ? { ...p, pickStatus: "picking" }
                              : {
                                  ...p,
                                  pickStatus: "locked",
                                  lockedAt: Date.now(),
                                }
                          )
                        }
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                          isLocked
                            ? "bg-gradient-to-b from-[#063321] to-[#042115] border border-emerald-500 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.22)] hover:brightness-110"
                            : "bg-white text-zinc-950 hover:bg-zinc-200"
                        }`}
                      >
                        {isLocked ? (
                          <>
                            <LockOpen className="w-3.5 h-3.5" />
                            Unlock
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" />
                            Lock
                          </>
                        )}
                      </button>

                      {isLocked && (
                        <button
                          type="button"
                          onClick={() =>
                            updatePlayer(teamKey, player.id, (p) => ({
                              ...p,
                              pickStatus: "locked",
                              lockedAt: Date.now(),
                            }))
                          }
                          className="p-1.5 text-zinc-400 hover:text-white transition-colors"
                          title="Replay Lock Animation on OBS"
                        >
                          <Sparkles className="w-4 h-4" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          updatePlayer(teamKey, player.id, (p) => ({
                            ...p,
                            agentId: null,
                            pickStatus: "empty",
                            lockedAt: null,
                          }))
                        }
                        className="p-1.5 text-zinc-500 hover:text-rose-400 transition-colors"
                        title="Clear Agent"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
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
      {/* Map & Batch Pick Controls */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MapIcon className="w-4 h-4 text-zinc-300 shrink-0" />
          <span className="text-xs font-broadcast font-bold uppercase tracking-wider text-zinc-400">
            Map
          </span>
          <select
            value={state.mapId}
            onChange={(e) => onCommit({ ...state, mapId: e.target.value })}
            className="bg-[#0c0c0f] border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-broadcast font-bold uppercase text-white focus:outline-none focus:border-zinc-400"
          >
            {maps.map((m) => (
              <option key={m.uuid} value={m.uuid}>
                {m.displayName}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={defaultDirectLock}
              onChange={(e) => setDefaultDirectLock(e.target.checked)}
              className="accent-white rounded"
            />
            Direct Lock
          </label>

          <button
            type="button"
            onClick={handleLockAllPicked}
            className="px-2.5 py-1.5 rounded-lg bg-gradient-to-b from-[#063321] to-[#042115] border border-emerald-500 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 shadow-[0_0_12px_rgba(16,185,129,0.2)] hover:brightness-110 transition-all"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock All
          </button>

          <button
            type="button"
            onClick={handleClearAllPicks}
            className="px-2.5 py-1.5 rounded-lg bg-[#161214] border border-rose-500/35 hover:border-rose-400 text-xs font-semibold text-rose-300 flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Picks
          </button>
        </div>
      </div>

      {/* Team Agent Pick Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {renderTeamColumn("leftTeam", state.theme.teamLeftBar)}
        {renderTeamColumn("rightTeam", state.theme.teamRightBar)}
      </div>

      <AgentPickerModal
        open={Boolean(pickerTarget)}
        playerName={activePlayer?.name ?? ""}
        teamName={activeTeam?.name ?? ""}
        currentAgentId={activePlayer?.agentId ?? null}
        usedAgentIds={usedAgentIds}
        agents={agents}
        defaultDirectLock={defaultDirectLock}
        onSelect={(agentId, directLock) => {
          if (!pickerTarget) return;
          updatePlayer(pickerTarget.teamKey, pickerTarget.playerId, (p) => ({
            ...p,
            agentId,
            pickStatus: directLock ? "locked" : "picking",
            lockedAt: directLock ? Date.now() : p.lockedAt,
          }));
        }}
        onClose={() => setPickerTarget(null)}
      />
    </div>
  );
}
