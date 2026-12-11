"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crown,
  Database,
  Download,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import type {
  BestOfFormat,
  MatchRecord,
  MatchSummary,
  OverlayState,
  TeamState,
  ValorantAgent,
} from "@/types/overlay";
import {
  formatKDRatio,
  getActivePlayers,
  resolveAfterMatchRoster,
  resolveMatchObjectives,
} from "@/lib/stats";
import { TeamLogoDisplay } from "@/components/overlay/BroadcastLogos";
import { RoundWinGlyph } from "@/components/overlay/RoundWinGlyph";

interface MatchHistoryPageProps {
  liveState: OverlayState;
  agentsById: Map<string, ValorantAgent>;
  embeddedInModal?: boolean;
  onRolledBack?: (record: MatchRecord) => void;
}

interface MatchGroup {
  groupKey: string;
  isSeriesGroup: boolean;
  seriesId: string | null;
  bestOf: BestOfFormat;
  leftTeamName: string;
  rightTeamName: string;
  leftTeamLogoUrl: string | null;
  rightTeamLogoUrl: string | null;
  leftSeriesWins: number;
  rightSeriesWins: number;
  latestAt: number;
  maps: MatchSummary[];
}

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function MatchHistoryPage({
  liveState,
  agentsById,
  embeddedInModal = false,
  onRolledBack,
}: MatchHistoryPageProps) {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [rollbackNotice, setRollbackNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [detailsById, setDetailsById] = useState<Record<number, MatchRecord>>(
    {}
  );
  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/matches", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { matches?: MatchSummary[] };
        setMatches(data.matches ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMatches();
  }, [loadMatches, liveState.activeMatchId]);

  const handleToggleExpand = async (id: number) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    if (detailsById[id]) return;

    setLoadingDetailId(id);
    try {
      const res = await fetch(`/api/matches/${id}`, { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { record?: MatchRecord };
        if (data.record) {
          setDetailsById((prev) => ({ ...prev, [id]: data.record! }));
        }
      }
    } finally {
      setLoadingDetailId(null);
    }
  };

  /**
   * Full Game Rollback: restores Map Veto -> Draft Pick -> In-Game HUD -> After Match!
   */
  const handleFullRollback = async (m: MatchSummary) => {
    setBusyId(m.id);
    try {
      const res = await fetch(`/api/matches/${m.id}/rollback`, {
        method: "POST",
      });
      if (res.ok) {
        const data = (await res.json()) as { record?: MatchRecord };
        setRollbackNotice(
          `Rolled back all overlays (Map Veto → Draft Pick → In-Game → After Match) to #${m.id} (${m.leftTeamName} ${m.leftScore}–${m.rightScore} ${m.rightTeamName} • ${m.mapName})`
        );
        setTimeout(() => setRollbackNotice(null), 5000);
        if (data.record) {
          onRolledBack?.(data.record);
        }
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: number) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/matches/${id}`, { method: "DELETE" });
      if (res.ok) {
        const data = (await res.json()) as { matches?: MatchSummary[] };
        setMatches(data.matches ?? []);
        if (expandedId === id) setExpandedId(null);
      }
    } finally {
      setBusyId(null);
    }
  };

  const filteredMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return matches;
    return matches.filter(
      (m) =>
        m.leftTeamName.toLowerCase().includes(q) ||
        m.rightTeamName.toLowerCase().includes(q) ||
        m.mapName.toLowerCase().includes(q) ||
        (m.seriesId ?? "").toLowerCase().includes(q) ||
        `#${m.id}`.includes(q)
    );
  }, [matches, query]);

  const groupedMatches = useMemo<MatchGroup[]>(() => {
    const groupMap = new Map<string, MatchGroup>();

    for (const m of filteredMatches) {
      const isMultiMap = m.bestOf > 1;
      const teamPairKey = [
        m.leftTeamName.trim().toUpperCase(),
        m.rightTeamName.trim().toUpperCase(),
      ]
        .sort()
        .join("::VS::");
      const groupKey = isMultiMap
        ? m.seriesId
          ? `ser:${m.seriesId}:${teamPairKey}`
          : `bo${m.bestOf}:${teamPairKey}`
        : `bo1:${m.id}`;

      const existing = groupMap.get(groupKey);
      if (!existing) {
        const lWon = m.leftScore > m.rightScore ? 1 : 0;
        const rWon = m.rightScore > m.leftScore ? 1 : 0;
        groupMap.set(groupKey, {
          groupKey,
          isSeriesGroup: isMultiMap,
          seriesId: m.seriesId ?? null,
          bestOf: m.bestOf,
          leftTeamName: m.leftTeamName,
          rightTeamName: m.rightTeamName,
          leftTeamLogoUrl: m.leftTeamLogoUrl ?? null,
          rightTeamLogoUrl: m.rightTeamLogoUrl ?? null,
          leftSeriesWins: lWon,
          rightSeriesWins: rWon,
          latestAt: m.createdAt,
          maps: [m],
        });
      } else {
        existing.maps.push(m);
        existing.latestAt = Math.max(existing.latestAt, m.createdAt);
        const sameOrientation =
          m.leftTeamName.trim().toUpperCase() ===
          existing.leftTeamName.trim().toUpperCase();
        if (m.leftScore > m.rightScore) {
          if (sameOrientation) existing.leftSeriesWins += 1;
          else existing.rightSeriesWins += 1;
        } else if (m.rightScore > m.leftScore) {
          if (sameOrientation) existing.rightSeriesWins += 1;
          else existing.leftSeriesWins += 1;
        }
      }
    }

    return Array.from(groupMap.values())
      .map((g) => ({
        ...g,
        maps: [...g.maps].sort(
          (a, b) =>
            (a.mapNumber ?? 1) - (b.mapNumber ?? 1) ||
            a.createdAt - b.createdAt
        ),
      }))
      .sort((a, b) => b.latestAt - a.latestAt);
  }, [filteredMatches]);

  const handleExportCsv = () => {
    const headers = [
      "ID",
      "Timestamp",
      "SeriesID",
      "Format",
      "MapNumber",
      "Map",
      "LeftTeam",
      "LeftScore",
      "RightScore",
      "RightTeam",
      "Winner",
      "LeftPostPlants",
      "LeftDefuses",
      "RightPostPlants",
      "RightDefuses",
      "Source",
    ];
    const rows = filteredMatches.map((m) => {
      const winner =
        m.leftScore > m.rightScore
          ? m.leftTeamName
          : m.rightScore > m.leftScore
            ? m.rightTeamName
            : "DRAW";
      return [
        m.id,
        formatDateTime(m.createdAt),
        m.seriesId ?? "",
        `BO${m.bestOf}`,
        m.mapNumber ?? 1,
        m.mapName,
        m.leftTeamName,
        m.leftScore,
        m.rightScore,
        m.rightTeamName,
        winner,
        `${m.leftPostPlantWins ?? 0}/${m.leftPostPlantTotal ?? 0}`,
        m.leftDefuses ?? 0,
        `${m.rightPostPlantWins ?? 0}/${m.rightPostPlantTotal ?? 0}`,
        m.rightDefuses ?? 0,
        m.source,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `valorant-match-history-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderDetailTeamTable = (
    team: TeamState,
    accentHex: string,
    autoSort: boolean
  ) => {
    const roster = resolveAfterMatchRoster(team, autoSort);
    const ordered = [roster.mvp, ...roster.others];
    const activeCount = getActivePlayers(team).length;

    return (
      <div className="bg-[#0c0c0f] border border-zinc-800 rounded-lg p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between pb-1.5 border-b border-zinc-800">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-2 h-5 rounded-full shrink-0"
              style={{ backgroundColor: accentHex }}
            />
            <TeamLogoDisplay
              logoUrl={team.logoUrl}
              teamName={team.name}
              accentColor={accentHex}
              sizeClass="w-5 h-5"
            />
            <span className="font-broadcast font-bold uppercase text-sm text-white truncate">
              {team.name}
            </span>
            <span className="text-[10px] text-zinc-500">({activeCount}p)</span>
          </div>
          <span className="font-numeral font-extrabold text-lg text-white">
            {team.matchScore}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-zinc-500 border-b border-zinc-800/80">
                <th className="text-left py-1 font-semibold">Player</th>
                <th className="text-center py-1 font-semibold">K/D/A</th>
                <th className="text-center py-1 font-semibold">ACS</th>
                <th className="text-center py-1 font-semibold">FK</th>
                <th className="text-right py-1 font-semibold">K/D</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {ordered.map((p, idx) => {
                const agent = p.agentId ? agentsById.get(p.agentId) : undefined;
                const isMvp = idx === 0;
                return (
                  <tr key={`${team.name}-${p.id}`}>
                    <td className="py-1.5 pr-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-6 h-6 rounded overflow-hidden bg-zinc-900 shrink-0">
                          {agent && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={agent.displayIcon}
                              alt={agent.displayName}
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <span className="font-broadcast font-bold uppercase text-white truncate max-w-[120px]">
                              {p.name}
                            </span>
                            {isMvp && (
                              <Crown className="w-3 h-3 text-amber-400 shrink-0" />
                            )}
                          </div>
                          <span className="text-[10px] text-zinc-400 uppercase">
                            {agent?.displayName ?? "Unpicked"}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-1.5 text-center font-numeral font-bold text-white tabular-nums whitespace-nowrap">
                      {p.kills}/{p.deaths}/{p.assists}
                    </td>
                    <td className="py-1.5 text-center font-numeral font-bold text-amber-300 tabular-nums">
                      {p.acs}
                    </td>
                    <td className="py-1.5 text-center font-numeral font-bold text-zinc-300 tabular-nums">
                      {p.firstKills}
                    </td>
                    <td className="py-1.5 text-right font-numeral font-bold text-zinc-200 tabular-nums">
                      {formatKDRatio(p.kills, p.deaths)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderMatchRow = (m: MatchSummary, insideSeries: boolean) => {
    const isExpanded = expandedId === m.id;
    const isActiveMatch = liveState.activeMatchId === m.id;
    const leftWon = m.leftScore > m.rightScore;
    const rightWon = m.rightScore > m.leftScore;
    const detail = detailsById[m.id];
    const detailObj = detail
      ? resolveMatchObjectives(
          detail.snapshot.leftTeam,
          detail.snapshot.rightTeam,
          detail.snapshot.roundHistory
        )
      : null;

    return (
      <div
        key={m.id}
        className={`overflow-hidden transition-all ${
          insideSeries
            ? isActiveMatch
              ? "bg-emerald-950/20"
              : "bg-[#111114]"
            : `rounded-xl border ${
                isActiveMatch
                  ? "bg-[#111114] border-emerald-500/70"
                  : "bg-[#111114] border-zinc-800"
              }`
        }`}
      >
        <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
          {/* Left: Meta + Map Score */}
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <div className="flex flex-col gap-0.5 shrink-0">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[11px] font-bold text-zinc-400">
                  #{m.id}
                </span>
                {insideSeries ? (
                  <span className="px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 font-broadcast font-bold text-[10px] text-zinc-200">
                    MAP {m.mapNumber ?? 1}
                  </span>
                ) : (
                  <span className="px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 font-broadcast font-bold text-[10px] text-zinc-200">
                    BO{m.bestOf}
                  </span>
                )}
                <span className="px-1.5 py-0.5 rounded bg-[#18181c] border border-zinc-700 font-broadcast font-bold uppercase text-[10px] text-white">
                  {m.mapName}
                </span>
                {isActiveMatch && (
                  <span className="px-1.5 py-0.5 rounded bg-gradient-to-b from-[#063321] to-[#042115] border border-emerald-500 font-broadcast font-bold uppercase text-[10px] text-emerald-300">
                    Active
                  </span>
                )}
              </div>
              <span className="text-[10px] text-zinc-500 font-mono">
                {formatDateTime(m.createdAt)}
              </span>
            </div>

            {/* Score Pill */}
            <div className="flex items-center gap-2 bg-[#0c0c0f] border border-zinc-800 rounded-lg px-2.5 py-1.5">
              <div className="flex items-center gap-1.5">
                <TeamLogoDisplay
                  logoUrl={m.leftTeamLogoUrl ?? null}
                  teamName={m.leftTeamName}
                  accentColor={liveState.theme.teamLeftBar}
                  sizeClass="w-5 h-5"
                />
                <span
                  className={`font-broadcast font-bold uppercase text-xs ${
                    leftWon ? "text-white" : "text-zinc-400"
                  }`}
                >
                  {m.leftTeamName}
                </span>
              </div>

              <div className="font-numeral font-extrabold text-sm sm:text-base tabular-nums px-1">
                <span className={leftWon ? "text-white" : "text-zinc-400"}>
                  {m.leftScore}
                </span>
                <span className="text-zinc-600 mx-1">-</span>
                <span className={rightWon ? "text-white" : "text-zinc-400"}>
                  {m.rightScore}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <span
                  className={`font-broadcast font-bold uppercase text-xs ${
                    rightWon ? "text-white" : "text-zinc-400"
                  }`}
                >
                  {m.rightTeamName}
                </span>
                <TeamLogoDisplay
                  logoUrl={m.rightTeamLogoUrl ?? null}
                  teamName={m.rightTeamName}
                  accentColor={liveState.theme.teamRightBar}
                  sizeClass="w-5 h-5"
                />
              </div>
            </div>

            {/* Objectives micro summary */}
            <div className="hidden lg:flex items-center gap-2 text-[11px] text-zinc-400 font-mono">
              <span>
                PP: {m.leftPostPlantWins ?? 0}/{m.leftPostPlantTotal ?? 0} vs{" "}
                {m.rightPostPlantWins ?? 0}/{m.rightPostPlantTotal ?? 0}
              </span>
              <span className="text-zinc-600">|</span>
              <span>
                DEF: {m.leftDefuses ?? 0} vs {m.rightDefuses ?? 0}
              </span>
            </div>
          </div>

          {/* Right Actions: Full Game Rollback + Box Score + Delete */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={busyId === m.id}
              onClick={() => handleFullRollback(m)}
              className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-50 text-zinc-950 text-xs font-broadcast font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors"
              title="Rollback ALL overlays (Map Veto, Draft Pick, In-Game HUD & After Match) back to this exact game"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {busyId === m.id ? "Restoring..." : "Rollback Game"}
            </button>

            <button
              type="button"
              onClick={() => handleToggleExpand(m.id)}
              className="px-2.5 py-1.5 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-zinc-500 text-xs font-semibold text-zinc-200 flex items-center gap-1 transition-colors"
            >
              {isExpanded ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  Hide
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  Box Score
                </>
              )}
            </button>

            <button
              type="button"
              disabled={busyId === m.id}
              onClick={() => handleDelete(m.id)}
              className="p-1.5 rounded-lg bg-[#161214] border border-rose-500/30 hover:border-rose-400 text-zinc-400 hover:text-rose-300 transition-colors"
              title="Delete archived match"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Expanded Full Box Score & Round-by-Round Log */}
        {isExpanded && (
          <div className="border-t border-zinc-800 bg-[#09090b] p-4 flex flex-col gap-3">
            {loadingDetailId === m.id || !detail ? (
              <div className="text-xs text-zinc-400 py-4 text-center">
                Loading full player stats & round log...
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-[#111114] border border-zinc-800 rounded-lg px-3 py-2">
                  <span className="font-broadcast font-bold uppercase text-zinc-200">
                    {detail.snapshot.eventTitle} • {detail.mapName} (BO
                    {detail.bestOf})
                  </span>
                  {detailObj && (
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-zinc-300">
                      <span>
                        Post Plants:{" "}
                        <strong className="text-white">
                          {detailObj.left.postPlantWins}/
                          {detailObj.left.postPlantTotal}
                        </strong>{" "}
                        vs{" "}
                        <strong className="text-white">
                          {detailObj.right.postPlantWins}/
                          {detailObj.right.postPlantTotal}
                        </strong>
                      </span>
                      <span className="text-zinc-600">•</span>
                      <span>
                        Defuses:{" "}
                        <strong className="text-white">
                          {detailObj.left.defuses}
                        </strong>{" "}
                        vs{" "}
                        <strong className="text-white">
                          {detailObj.right.defuses}
                        </strong>
                      </span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {renderDetailTeamTable(
                    detail.snapshot.leftTeam,
                    liveState.theme.teamLeftBar,
                    detail.snapshot.autoSortAfterMatch
                  )}
                  {renderDetailTeamTable(
                    detail.snapshot.rightTeam,
                    liveState.theme.teamRightBar,
                    detail.snapshot.autoSortAfterMatch
                  )}
                </div>

                {detail.snapshot.roundHistory &&
                  detail.snapshot.roundHistory.length > 0 && (
                    <div className="bg-[#111114] border border-zinc-800 rounded-lg p-2.5 overflow-x-auto">
                      <div className="text-[10px] font-broadcast font-bold uppercase tracking-wider text-zinc-400 mb-2">
                        Round-by-Round Log ({detail.snapshot.roundHistory.length}{" "}
                        Rounds)
                      </div>
                      <div className="flex items-end gap-1 min-w-max">
                        {[...detail.snapshot.roundHistory]
                          .sort((a, b) => a.roundNumber - b.roundNumber)
                          .map((r) => {
                            const leftW = r.winner === "left";
                            return (
                              <div
                                key={`hist-${m.id}-r${r.roundNumber}`}
                                className="flex flex-col items-center gap-1"
                                title={`R${r.roundNumber}: ${
                                  leftW
                                    ? detail.leftTeamName
                                    : detail.rightTeamName
                                } (${r.winType.toUpperCase()})`}
                              >
                                <span className="text-[9px] font-numeral text-zinc-500">
                                  {String(r.roundNumber).padStart(2, "0")}
                                </span>
                                <div
                                  className="w-6 h-6 rounded-[2px] border flex items-center justify-center"
                                  style={{
                                    borderColor: leftW
                                      ? `${liveState.theme.teamLeftBar}66`
                                      : "rgba(255,255,255,0.06)",
                                    backgroundColor: leftW
                                      ? `${liveState.theme.teamLeftBar}18`
                                      : "transparent",
                                  }}
                                >
                                  {leftW && (
                                    <RoundWinGlyph
                                      winType={r.winType}
                                      color={liveState.theme.teamLeftBar}
                                      sizeClass="w-3.5 h-3.5"
                                    />
                                  )}
                                </div>
                                <div
                                  className="w-6 h-6 rounded-[2px] border flex items-center justify-center"
                                  style={{
                                    borderColor: !leftW
                                      ? `${liveState.theme.teamRightBar}66`
                                      : "rgba(255,255,255,0.06)",
                                    backgroundColor: !leftW
                                      ? `${liveState.theme.teamRightBar}18`
                                      : "transparent",
                                  }}
                                >
                                  {!leftW && (
                                    <RoundWinGlyph
                                      winType={r.winType}
                                      color={liveState.theme.teamRightBar}
                                      sizeClass="w-3.5 h-3.5"
                                    />
                                  )}
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3.5">
      {/* 1. Toolbar & Export Controls */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2.5 ${
          embeddedInModal
            ? ""
            : "bg-[#111114] border border-zinc-800 rounded-xl p-4"
        }`}
      >
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search team, map, series ID, or #match ID..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0c0c0f] border border-zinc-800 focus:border-zinc-400 focus:outline-none text-xs text-white placeholder:text-zinc-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0c0c0f] border border-zinc-800 text-xs">
            <Database className="w-3.5 h-3.5 text-zinc-400" />
            <span className="font-numeral font-bold text-white">
              {matches.length}
            </span>
            <span className="text-zinc-400">Maps</span>
            <span className="text-zinc-700">•</span>
            <span className="font-numeral font-bold text-white">
              {groupedMatches.length}
            </span>
            <span className="text-zinc-400">Series</span>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredMatches.length === 0}
            className="px-3 py-1.5 rounded-lg bg-[#16161b] border border-zinc-700 hover:border-zinc-400 disabled:opacity-40 text-zinc-100 text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={loadMatches}
            className="p-1.5 rounded-lg bg-[#16161b] border border-zinc-800 hover:border-zinc-500 text-zinc-300 hover:text-white transition-colors"
            title="Refresh history"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Live Rollback Confirmation Banner */}
      {rollbackNotice && (
        <div className="p-3 rounded-xl bg-gradient-to-b from-[#063321] to-[#042115] border border-emerald-500 text-emerald-200 text-xs font-semibold flex items-center gap-2 shadow-[0_0_20px_rgba(16,185,129,0.2)]">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{rollbackNotice}</span>
        </div>
      )}

      {/* 2. Grouped Series & Standalone Match List */}
      {loading && matches.length === 0 ? (
        <div className="bg-[#0c0c0f] border border-zinc-800 rounded-xl py-12 text-center text-xs text-zinc-400">
          Loading match archive...
        </div>
      ) : groupedMatches.length === 0 ? (
        <div className="bg-[#0c0c0f] border border-zinc-800 rounded-xl py-12 text-center flex flex-col items-center gap-2">
          <History className="w-7 h-7 text-zinc-600" />
          <p className="text-sm font-semibold text-zinc-300">
            {matches.length === 0
              ? "No archived matches yet"
              : "No matches found for this filter"}
          </p>
          <p className="text-xs text-zinc-500 max-w-md px-4">
            Completed maps are automatically logged here when a match ends or
            when you click Next Map / Finish Match on 5. After Match.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {groupedMatches.map((group) =>
            group.isSeriesGroup ? (
              <div
                key={group.groupKey}
                className="rounded-xl border border-zinc-800 bg-[#111114] overflow-hidden"
              >
                {/* BO3 / BO5 Team Series Header */}
                <div className="px-4 py-3 bg-[#16161b] border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="px-2 py-0.5 rounded bg-white text-zinc-950 font-broadcast font-bold uppercase text-[10px] tracking-wider">
                      BO{group.bestOf} SERIES
                    </span>

                    <div className="flex items-center gap-2">
                      <TeamLogoDisplay
                        logoUrl={group.leftTeamLogoUrl}
                        teamName={group.leftTeamName}
                        accentColor={liveState.theme.teamLeftBar}
                        sizeClass="w-5 h-5"
                      />
                      <span className="font-broadcast font-bold uppercase text-sm text-white">
                        {group.leftTeamName}
                      </span>
                      <span className="font-numeral font-extrabold text-base text-white px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800">
                        {group.leftSeriesWins} – {group.rightSeriesWins}
                      </span>
                      <span className="font-broadcast font-bold uppercase text-sm text-white">
                        {group.rightTeamName}
                      </span>
                      <TeamLogoDisplay
                        logoUrl={group.rightTeamLogoUrl}
                        teamName={group.rightTeamName}
                        accentColor={liveState.theme.teamRightBar}
                        sizeClass="w-5 h-5"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400">
                    <span>
                      {group.maps.length}{" "}
                      {group.maps.length === 1 ? "Map" : "Maps"}
                    </span>
                    {group.seriesId && (
                      <>
                        <span className="text-zinc-700">•</span>
                        <span>{group.seriesId}</span>
                      </>
                    )}
                    <span className="text-zinc-700">•</span>
                    <span>{formatDateTime(group.latestAt)}</span>
                  </div>
                </div>

                {/* Stacked Maps Inside This BO3/BO5 Series */}
                <div className="divide-y divide-zinc-800/80">
                  {group.maps.map((m) => renderMatchRow(m, true))}
                </div>
              </div>
            ) : (
              renderMatchRow(group.maps[0], false)
            )
          )}
        </div>
      )}
    </div>
  );
}
