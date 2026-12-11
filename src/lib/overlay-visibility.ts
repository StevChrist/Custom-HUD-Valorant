import type { OverlayVisibilityConfig } from "@/types/overlay";

export type OverlaySourceKey =
  | "mapVeto"
  | "agentPick"
  | "inGame"
  | "afterMatch";

export const OVERLAY_SOURCE_KEYS: OverlaySourceKey[] = [
  "mapVeto",
  "agentPick",
  "inGame",
  "afterMatch",
];

const SEQ_FIELD_MAP: Record<
  OverlaySourceKey,
  "mapVetoSeq" | "agentPickSeq" | "inGameSeq" | "afterMatchSeq"
> = {
  mapVeto: "mapVetoSeq",
  agentPick: "agentPickSeq",
  inGame: "inGameSeq",
  afterMatch: "afterMatchSeq",
};

/**
 * Returns the single currently active overlay source (or null when all sources are OFF).
 * Priority fallback only triggers if legacy data had multiple flags true simultaneously.
 */
export function getActiveOverlaySource(
  vis?: Partial<OverlayVisibilityConfig> | null
): OverlaySourceKey | null {
  if (!vis) return "inGame";
  const active = OVERLAY_SOURCE_KEYS.filter((k) => Boolean(vis[k]));
  if (active.length === 0) return null;
  if (active.length === 1) return active[0];

  // Pick the most recently activated source (highest seq), fallback priority: inGame > afterMatch > agentPick > mapVeto
  const priorityOrder: OverlaySourceKey[] = [
    "inGame",
    "afterMatch",
    "agentPick",
    "mapVeto",
  ];
  let best: OverlaySourceKey = active[0];
  let bestSeq = -1;
  for (const key of priorityOrder) {
    if (!vis[key]) continue;
    const seq = Number(vis[SEQ_FIELD_MAP[key]] ?? 1);
    if (seq > bestSeq) {
      bestSeq = seq;
      best = key;
    }
  }
  return best;
}

/**
 * Guarantees mutually exclusive visibility: at most ONE source can be ON at any time.
 * If multiple flags are true (e.g., migrating from an older state file or partial update),
 * keeps whichever source was newly turned ON or has the highest activation sequence.
 */
export function enforceExclusiveVisibility(
  nextVis: OverlayVisibilityConfig,
  prevVis?: OverlayVisibilityConfig | null
): OverlayVisibilityConfig {
  const active = OVERLAY_SOURCE_KEYS.filter((k) => Boolean(nextVis[k]));
  if (active.length <= 1) {
    return nextVis;
  }

  // Prefer whichever source flipped from false -> true compared to prevVis
  let winner: OverlaySourceKey | null = null;
  if (prevVis) {
    winner =
      active.find((k) => !prevVis[k] && nextVis[k]) ??
      active.find(
        (k) => nextVis[SEQ_FIELD_MAP[k]] > prevVis[SEQ_FIELD_MAP[k]]
      ) ??
      null;
  }
  if (!winner) {
    winner = getActiveOverlaySource(nextVis);
  }

  return {
    ...nextVis,
    mapVeto: winner === "mapVeto",
    agentPick: winner === "agentPick",
    inGame: winner === "inGame",
    afterMatch: winner === "afterMatch",
  };
}

/**
 * Produces an updated OverlayVisibilityConfig where turning a target ON automatically
 * turns all other sources OFF, or turns everything OFF when target is null / turnOn=false.
 */
export function buildExclusiveVisibility(
  current: OverlayVisibilityConfig,
  target: OverlaySourceKey | null,
  turnOn: boolean
): OverlayVisibilityConfig {
  if (!target || !turnOn) {
    return {
      ...current,
      mapVeto: false,
      agentPick: false,
      inGame: false,
      afterMatch: false,
    };
  }
  const seqField = SEQ_FIELD_MAP[target];
  return {
    ...current,
    mapVeto: target === "mapVeto",
    agentPick: target === "agentPick",
    inGame: target === "inGame",
    afterMatch: target === "afterMatch",
    [seqField]: (current[seqField] ?? 1) + 1,
  };
}
