"use client";

import React from "react";
import {
  ArrowLeftRight,
  Ban,
  CheckCircle2,
  Map as MapIcon,
  RotateCcw,
  Shield,
  Sparkles,
} from "lucide-react";
import type { MapVetoState, OverlayState, ValorantMap } from "@/types/overlay";
import {
  buildEmptyMapVeto,
  resizeMapVetoForBestOf,
  syncMapVetoToState,
} from "@/lib/map-veto";
import { TeamLogoDisplay } from "@/components/overlay/BroadcastLogos";

interface MapVetoEditorProps {
  state: OverlayState;
  maps: ValorantMap[];
  onCommit: (next: OverlayState) => void;
}

export function MapVetoEditor({
  state,
  maps,
  onCommit,
}: MapVetoEditorProps) {
  const { leftTeam, rightTeam, bestOf, theme, mapVeto } = state;
  const mapsById = new Map(maps.map((m) => [m.uuid, m]));

  const usedMapIds = new Set<string>();
  for (const b of mapVeto.bans) {
    if (b.mapId) usedMapIds.add(b.mapId);
  }
  for (const p of mapVeto.picks) {
    if (p.mapId) usedMapIds.add(p.mapId);
  }

  const commitVeto = (
    updater: (curr: MapVetoState) => MapVetoState,
    applySides = true
  ) => {
    const nextVeto = updater(mapVeto);
    const synced = syncMapVetoToState(state, nextVeto, maps, { applySides });
    onCommit(synced);
  };

  const handleFirstTurn = (team: "left" | "right") => {
    commitVeto((curr) => resizeMapVetoForBestOf(curr, bestOf, team));
  };

  const handleBanChange = (banIdx: number, mapId: string | null) => {
    commitVeto((curr) => ({
      ...curr,
      bans: curr.bans.map((b, i) => (i === banIdx ? { ...b, mapId } : b)),
    }));
  };

  const handlePickMapChange = (pickIdx: number, mapId: string | null) => {
    commitVeto((curr) => ({
      ...curr,
      picks: curr.picks.map((p, i) => (i === pickIdx ? { ...p, mapId } : p)),
    }));
  };

  const handleToggleDefSide = (pickIdx: number) => {
    commitVeto((curr) => ({
      ...curr,
      picks: curr.picks.map((p, i) =>
        i === pickIdx
          ? { ...p, defTeam: p.defTeam === "left" ? "right" : "left" }
          : p
      ),
    }));
  };

  const handleSetActiveMap = (pickIdx: number) => {
    commitVeto((curr) => ({
      ...curr,
      activeMapIndex: pickIdx,
    }));
  };

  const handleClearVeto = () => {
    commitVeto(() => buildEmptyMapVeto(bestOf, mapVeto.firstTurn), false);
  };

  const handleAutoFillDecider = () => {
    const remaining = maps.filter((m) => !usedMapIds.has(m.uuid));
    if (remaining.length === 0) return;
    const deciderIdx = mapVeto.picks.length - 1;
    if (deciderIdx < 0) return;
    handlePickMapChange(deciderIdx, remaining[0].uuid);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Veto Controls Header (First Turn flush right) */}
      <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <MapIcon className="w-4 h-4 text-zinc-300 shrink-0" />
          <div className="min-w-0">
            <h2 className="font-broadcast font-bold uppercase text-sm tracking-wider text-white">
              BO{bestOf} Map Ban / Pick Veto
            </h2>
            <p className="text-[11px] text-zinc-400">
              Auto-syncs active Map, Series Maps HUD & Starting ATK/DEF sides to Draft Pick, In-Game & After Match.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
          <button
            type="button"
            onClick={handleAutoFillDecider}
            className="px-2.5 py-1.5 rounded-lg bg-[#16161b] border border-zinc-700 hover:border-zinc-400 text-zinc-200 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            title="Pick an unused map automatically as the Decider"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Auto Decider
          </button>

          <button
            type="button"
            onClick={handleClearVeto}
            className="px-2.5 py-1.5 rounded-lg bg-[#161214] border border-rose-500/35 hover:border-rose-400 text-rose-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Clear Veto
          </button>

          {/* First Turn Toggle — flush far right */}
          <div className="flex items-center gap-1 bg-[#09090b] border border-zinc-800 rounded-lg p-1 text-xs">
            <span className="text-[10px] font-broadcast uppercase text-zinc-400 px-1.5 whitespace-nowrap">
              First Turn:
            </span>
            <button
              type="button"
              onClick={() => handleFirstTurn("left")}
              className={`px-2.5 py-1 rounded font-broadcast font-bold uppercase transition-colors ${
                mapVeto.firstTurn === "left"
                  ? "bg-blue-600 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              {leftTeam.name}
            </button>
            <button
              type="button"
              onClick={() => handleFirstTurn("right")}
              className={`px-2.5 py-1 rounded font-broadcast font-bold uppercase transition-colors ${
                mapVeto.firstTurn === "right"
                  ? "bg-rose-600 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              {rightTeam.name}
            </button>
          </div>
        </div>
      </div>

      {/* 2. Bans & Picks Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[310px_1fr] gap-4">
        {/* LEFT CARD: BANS */}
        <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between pb-2 border-b border-zinc-800/80">
            <div className="flex items-center gap-2">
              <Ban className="w-4 h-4 text-rose-400" />
              <h3 className="font-broadcast font-bold uppercase text-xs tracking-wider text-white">
                Map Bans ({mapVeto.bans.length})
              </h3>
            </div>
            <span className="text-[10px] font-mono text-zinc-400">
              {mapVeto.bans.filter((b) => Boolean(b.mapId)).length}/
              {mapVeto.bans.length} Locked
            </span>
          </div>

          <div className="flex flex-col gap-2.5">
            {mapVeto.bans.map((ban, idx) => {
              const isLeft = ban.team === "left";
              const teamName = isLeft ? leftTeam.name : rightTeam.name;
              const teamColor = isLeft ? theme.teamLeftBar : theme.teamRightBar;
              const selectedMap = ban.mapId ? mapsById.get(ban.mapId) : undefined;

              return (
                <div
                  key={ban.id}
                  className="bg-[#0c0c0f] border border-zinc-800/90 rounded-lg p-2.5 flex items-center gap-2.5"
                  style={{ borderLeft: `3px solid ${teamColor}` }}
                >
                  <div className="w-12 h-9 rounded overflow-hidden bg-zinc-900 border border-zinc-800 shrink-0 flex items-center justify-center">
                    {selectedMap ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={selectedMap.splash}
                        alt={selectedMap.displayName}
                        className="w-full h-full object-cover grayscale opacity-75"
                      />
                    ) : (
                      <Ban className="w-3.5 h-3.5 text-zinc-600" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <span
                      className="text-[10px] font-broadcast font-bold uppercase tracking-wider truncate"
                      style={{ color: teamColor }}
                    >
                      Ban {idx + 1} • {teamName}
                    </span>
                    <select
                      value={ban.mapId ?? ""}
                      onChange={(e) =>
                        handleBanChange(idx, e.target.value || null)
                      }
                      className="w-full bg-[#16161b] border border-zinc-800 rounded px-2 py-1 text-xs font-broadcast font-bold uppercase text-white focus:outline-none focus:border-zinc-400"
                    >
                      <option value="">— Select Banned Map —</option>
                      {maps.map((m) => {
                        const takenElsewhere =
                          usedMapIds.has(m.uuid) && ban.mapId !== m.uuid;
                        return (
                          <option
                            key={m.uuid}
                            value={m.uuid}
                            disabled={takenElsewhere}
                          >
                            {m.displayName.toUpperCase()}
                            {takenElsewhere ? " (Used)" : ""}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT CARD: PICKED MAPS & DECIDER + SIDE SELECTION */}
        <div className="bg-[#111114] border border-zinc-800 rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-800/80">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-zinc-300" />
              <h3 className="font-broadcast font-bold uppercase text-xs tracking-wider text-white">
                Series Maps & Starting Sides (BO{bestOf})
              </h3>
            </div>
            <span className="text-[11px] text-zinc-400">
              Active Map syncs automatically to Draft Pick, HUD & After Match
            </span>
          </div>

          <div
            className={`grid gap-3 ${
              mapVeto.picks.length === 1
                ? "grid-cols-1 max-w-md"
                : mapVeto.picks.length === 3
                  ? "grid-cols-1 md:grid-cols-3"
                  : "grid-cols-1 md:grid-cols-2 2xl:grid-cols-3"
            }`}
          >
            {mapVeto.picks.map((pick, idx) => {
              const isDecider = pick.pickedBy === "decider";
              const isLeftPick = pick.pickedBy === "left";
              const pickColor = isDecider
                ? theme.accentPrimary
                : isLeftPick
                  ? theme.teamLeftBar
                  : theme.teamRightBar;
              const selectedMap = pick.mapId
                ? mapsById.get(pick.mapId)
                : undefined;
              const isActive = idx === mapVeto.activeMapIndex;
              const seriesEntry = state.inGame.seriesMaps?.[idx];
              const isCompleted = seriesEntry?.status === "completed";
              const defTeamObj =
                pick.defTeam === "left" ? leftTeam : rightTeam;
              const atkTeamObj =
                pick.defTeam === "left" ? rightTeam : leftTeam;

              return (
                <div
                  key={pick.id}
                  className={`rounded-xl border overflow-hidden flex flex-col transition-all ${
                    isActive
                      ? "bg-[#16161b] border-zinc-400"
                      : "bg-[#0c0c0f] border-zinc-800"
                  }`}
                >
                  {/* Map Splash Preview */}
                  <div className="relative h-28 bg-zinc-950 overflow-hidden">
                    {selectedMap ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={selectedMap.splash}
                        alt={selectedMap.displayName}
                        className={`w-full h-full object-cover ${
                          isCompleted ? "grayscale opacity-55" : "opacity-85"
                        }`}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs font-broadcast uppercase tracking-widest text-zinc-600">
                        Select Map
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0c0c0f] via-transparent to-[#0c0c0f]/70" />

                    {/* Top Labels */}
                    <div className="absolute top-2 inset-x-2.5 flex items-center justify-between gap-2">
                      <span
                        className="px-2 py-0.5 rounded text-[10px] font-broadcast font-bold uppercase tracking-wider bg-black/85 border"
                        style={{
                          borderColor: `${pickColor}88`,
                          color: pickColor,
                        }}
                      >
                        {isDecider
                          ? "★ DECIDER"
                          : `MAP ${idx + 1} • ${isLeftPick ? leftTeam.name : rightTeam.name}`}
                      </span>

                      {isCompleted ? (
                        <span className="px-2 py-0.5 rounded bg-gradient-to-b from-[#063321] to-[#042115] border border-emerald-500/70 text-emerald-300 font-numeral font-bold text-[11px]">
                          {seriesEntry?.leftScore ?? 0}-{seriesEntry?.rightScore ?? 0}
                        </span>
                      ) : isActive ? (
                        <span className="px-2 py-0.5 rounded bg-white text-zinc-950 font-broadcast font-bold uppercase text-[10px] flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSetActiveMap(idx)}
                          className="px-2 py-0.5 rounded bg-black/80 border border-zinc-700 hover:border-white text-[10px] font-broadcast font-bold uppercase text-zinc-300 hover:text-white transition-colors"
                        >
                          Set Active
                        </button>
                      )}
                    </div>

                    <div className="absolute bottom-2 left-2.5 font-broadcast font-bold uppercase text-lg leading-none text-white drop-shadow">
                      {selectedMap?.displayName ?? `MAP ${idx + 1}`}
                    </div>
                  </div>

                  {/* Controls */}
                  <div className="p-3 flex flex-col gap-2.5">
                    <select
                      value={pick.mapId ?? ""}
                      onChange={(e) =>
                        handlePickMapChange(idx, e.target.value || null)
                      }
                      className="w-full bg-[#0c0c0f] border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-broadcast font-bold uppercase text-white focus:outline-none focus:border-zinc-400"
                    >
                      <option value="">— Select Map —</option>
                      {maps.map((m) => {
                        const takenElsewhere =
                          usedMapIds.has(m.uuid) && pick.mapId !== m.uuid;
                        return (
                          <option
                            key={m.uuid}
                            value={m.uuid}
                            disabled={takenElsewhere}
                          >
                            {m.displayName.toUpperCase()}
                            {takenElsewhere ? " (Used)" : ""}
                          </option>
                        );
                      })}
                    </select>

                    {/* Starting Side Selector */}
                    <button
                      type="button"
                      onClick={() => handleToggleDefSide(idx)}
                      className="w-full px-2.5 py-2 rounded-lg bg-[#0c0c0f] border border-zinc-800 hover:border-zinc-500 flex items-center justify-between gap-2 text-xs transition-colors"
                      title="Click to swap starting DEF / ATK sides for this map"
                    >
                      <div className="flex flex-col gap-1 min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="w-8 text-center py-0.5 rounded bg-blue-500/15 text-blue-300 font-broadcast font-bold text-[10px] shrink-0">
                            DEF
                          </span>
                          <TeamLogoDisplay
                            logoUrl={defTeamObj.logoUrl}
                            teamName={defTeamObj.name}
                            accentColor={
                              pick.defTeam === "left"
                                ? theme.teamLeftBar
                                : theme.teamRightBar
                            }
                            sizeClass="w-4 h-4"
                          />
                          <span className="font-broadcast font-bold uppercase text-white truncate">
                            {defTeamObj.name}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="w-8 text-center py-0.5 rounded bg-rose-500/15 text-rose-300 font-broadcast font-bold text-[10px] shrink-0">
                            ATK
                          </span>
                          <TeamLogoDisplay
                            logoUrl={atkTeamObj.logoUrl}
                            teamName={atkTeamObj.name}
                            accentColor={
                              pick.defTeam === "left"
                                ? theme.teamRightBar
                                : theme.teamLeftBar
                            }
                            sizeClass="w-4 h-4"
                          />
                          <span className="font-broadcast font-bold uppercase text-zinc-300 truncate">
                            {atkTeamObj.name}
                          </span>
                        </div>
                      </div>

                      <ArrowLeftRight className="w-4 h-4 text-zinc-400 shrink-0" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
