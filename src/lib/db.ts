import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  ActivityLogEntry,
  BestOfFormat,
  LoginLogEntry,
  MatchRecord,
  MatchSnapshot,
  MatchSummary,
  OverlayState,
} from "@/types/overlay";
import {
  estimatePlayerAcs,
  getActivePlayers,
  resolveMatchObjectives,
} from "@/lib/stats";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_FILE = path.join(DATA_DIR, "matches.db");

const globalForDb = globalThis as unknown as {
  __valorantMatchDb?: DatabaseSync;
};

function getDb(): DatabaseSync {
  if (!globalForDb.__valorantMatchDb) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const db = new DatabaseSync(DB_FILE);
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS matches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at INTEGER NOT NULL,
        source TEXT NOT NULL,
        map_id TEXT NOT NULL,
        map_name TEXT NOT NULL,
        best_of INTEGER NOT NULL,
        left_team_name TEXT NOT NULL,
        right_team_name TEXT NOT NULL,
        left_score INTEGER NOT NULL,
        right_score INTEGER NOT NULL,
        left_active_count INTEGER NOT NULL,
        right_active_count INTEGER NOT NULL,
        snapshot_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_matches_created_at ON matches(created_at DESC);

      CREATE TABLE IF NOT EXISTS activity_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at INTEGER NOT NULL,
        actor TEXT NOT NULL,
        category TEXT NOT NULL,
        action TEXT NOT NULL,
        details TEXT,
        ip TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_activity_created_at ON activity_logs(created_at DESC);

      CREATE TABLE IF NOT EXISTS login_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at INTEGER NOT NULL,
        username TEXT NOT NULL,
        event TEXT NOT NULL,
        success INTEGER NOT NULL,
        ip TEXT,
        user_agent TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_login_created_at ON login_logs(created_at DESC);
    `);
    globalForDb.__valorantMatchDb = db;
  }
  return globalForDb.__valorantMatchDb;
}

interface MatchRow {
  id: number;
  created_at: number;
  source: string;
  map_id: string;
  map_name: string;
  best_of: number;
  left_team_name: string;
  right_team_name: string;
  left_score: number;
  right_score: number;
  left_active_count: number;
  right_active_count: number;
  snapshot_json?: string;
}

function toBestOf(val: number): BestOfFormat {
  return val === 1 || val === 3 || val === 5 ? val : 3;
}

function toSource(val: string): MatchRecord["source"] {
  if (val === "auto-vision" || val === "auto-score") return val;
  return "manual";
}

export function buildSnapshotFromState(
  state: OverlayState,
  mapName: string,
  source: MatchSnapshot["source"]
): MatchSnapshot {
  const totalRounds = Math.max(
    1,
    state.leftTeam.matchScore + state.rightTeam.matchScore
  );

  const normalizeTeam = (team: OverlayState["leftTeam"]) => ({
    ...team,
    players: team.players.map((p) => ({
      ...p,
      acs:
        p.acs > 0 || (p.kills === 0 && p.deaths === 0)
          ? p.acs
          : estimatePlayerAcs(p, totalRounds),
    })),
  });

  return {
    seriesId: state.seriesId,
    mapNumber: Math.max(1, (state.mapVeto?.activeMapIndex ?? 0) + 1),
    mapId: state.afterMatchMapId || state.mapId,
    mapName,
    bestOf: state.bestOf,
    eventTitle: state.inGame.eventTitle,
    autoSortAfterMatch: state.autoSortAfterMatch,
    leftTeam: normalizeTeam(state.leftTeam),
    rightTeam: normalizeTeam(state.rightTeam),
    roundHistory: state.inGame.roundHistory.map((r) => ({ ...r })),
    mapVeto: state.mapVeto
      ? {
          firstTurn: state.mapVeto.firstTurn,
          bans: state.mapVeto.bans.map((b) => ({ ...b })),
          picks: state.mapVeto.picks.map((p) => ({ ...p })),
          activeMapIndex: state.mapVeto.activeMapIndex,
        }
      : undefined,
    seriesMaps: state.inGame.seriesMaps
      ? state.inGame.seriesMaps.map((m) => ({ ...m }))
      : undefined,
    savedAt: Date.now(),
    source,
  };
}

export function saveMatchResult(
  state: OverlayState,
  mapName: string,
  source: MatchRecord["source"]
): MatchRecord {
  const db = getDb();
  const snapshot = buildSnapshotFromState(state, mapName, source);
  const leftActiveCount = getActivePlayers(snapshot.leftTeam).length;
  const rightActiveCount = getActivePlayers(snapshot.rightTeam).length;
  const createdAt = snapshot.savedAt;

  const stmt = db.prepare(`
    INSERT INTO matches (
      created_at, source, map_id, map_name, best_of,
      left_team_name, right_team_name, left_score, right_score,
      left_active_count, right_active_count, snapshot_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const result = stmt.run(
    createdAt,
    source,
    snapshot.mapId,
    snapshot.mapName,
    snapshot.bestOf,
    snapshot.leftTeam.name || "TEAM A",
    snapshot.rightTeam.name || "TEAM B",
    snapshot.leftTeam.matchScore,
    snapshot.rightTeam.matchScore,
    leftActiveCount,
    rightActiveCount,
    JSON.stringify(snapshot)
  );

  const id = Number(result.lastInsertRowid);
  return {
    id,
    createdAt,
    source,
    seriesId: snapshot.seriesId,
    mapNumber: snapshot.mapNumber,
    mapId: snapshot.mapId,
    mapName: snapshot.mapName,
    bestOf: snapshot.bestOf,
    leftTeamName: snapshot.leftTeam.name || "TEAM A",
    rightTeamName: snapshot.rightTeam.name || "TEAM B",
    leftTeamLogoUrl: snapshot.leftTeam.logoUrl ?? null,
    rightTeamLogoUrl: snapshot.rightTeam.logoUrl ?? null,
    leftScore: snapshot.leftTeam.matchScore,
    rightScore: snapshot.rightTeam.matchScore,
    leftActiveCount,
    rightActiveCount,
    snapshot,
  };
}

export function listMatchResults(limit = 100): MatchSummary[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, created_at, source, map_id, map_name, best_of,
              left_team_name, right_team_name, left_score, right_score,
              left_active_count, right_active_count, snapshot_json
       FROM matches
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(limit) as unknown as MatchRow[];

  return rows.map((r) => {
    let snap: MatchSnapshot | null = null;
    if (r.snapshot_json) {
      try {
        snap = JSON.parse(r.snapshot_json) as MatchSnapshot;
      } catch {
        snap = null;
      }
    }
    const obj = snap
      ? resolveMatchObjectives(snap.leftTeam, snap.rightTeam, snap.roundHistory)
      : null;

    return {
      id: r.id,
      createdAt: r.created_at,
      source: toSource(r.source),
      seriesId: snap?.seriesId,
      mapNumber: snap?.mapNumber,
      mapId: r.map_id,
      mapName: r.map_name,
      bestOf: toBestOf(r.best_of),
      leftTeamName: r.left_team_name,
      rightTeamName: r.right_team_name,
      leftTeamLogoUrl: snap?.leftTeam.logoUrl ?? null,
      rightTeamLogoUrl: snap?.rightTeam.logoUrl ?? null,
      leftScore: r.left_score,
      rightScore: r.right_score,
      leftActiveCount: r.left_active_count,
      rightActiveCount: r.right_active_count,
      leftPostPlantWins: obj?.left.postPlantWins ?? 0,
      leftPostPlantTotal: obj?.left.postPlantTotal ?? 0,
      leftDefuses: obj?.left.defuses ?? 0,
      rightPostPlantWins: obj?.right.postPlantWins ?? 0,
      rightPostPlantTotal: obj?.right.postPlantTotal ?? 0,
      rightDefuses: obj?.right.defuses ?? 0,
    };
  });
}

export function getMatchResultById(id: number): MatchRecord | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM matches WHERE id = ?`)
    .get(id) as unknown as MatchRow | undefined;

  if (!row || !row.snapshot_json) return null;
  const snapshot = JSON.parse(row.snapshot_json) as MatchSnapshot;

  return {
    id: row.id,
    createdAt: row.created_at,
    source: toSource(row.source),
    seriesId: snapshot.seriesId,
    mapNumber: snapshot.mapNumber,
    mapId: row.map_id,
    mapName: row.map_name,
    bestOf: toBestOf(row.best_of),
    leftTeamName: row.left_team_name,
    rightTeamName: row.right_team_name,
    leftTeamLogoUrl: snapshot.leftTeam.logoUrl ?? null,
    rightTeamLogoUrl: snapshot.rightTeam.logoUrl ?? null,
    leftScore: row.left_score,
    rightScore: row.right_score,
    leftActiveCount: row.left_active_count,
    rightActiveCount: row.right_active_count,
    snapshot,
  };
}

export function getLatestMatchResult(): MatchRecord | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM matches ORDER BY created_at DESC LIMIT 1`)
    .get() as unknown as MatchRow | undefined;

  if (!row || !row.snapshot_json) return null;
  const snapshot = JSON.parse(row.snapshot_json) as MatchSnapshot;

  return {
    id: row.id,
    createdAt: row.created_at,
    source: toSource(row.source),
    seriesId: snapshot.seriesId,
    mapNumber: snapshot.mapNumber,
    mapId: row.map_id,
    mapName: row.map_name,
    bestOf: toBestOf(row.best_of),
    leftTeamName: row.left_team_name,
    rightTeamName: row.right_team_name,
    leftTeamLogoUrl: snapshot.leftTeam.logoUrl ?? null,
    rightTeamLogoUrl: snapshot.rightTeam.logoUrl ?? null,
    leftScore: row.left_score,
    rightScore: row.right_score,
    leftActiveCount: row.left_active_count,
    rightActiveCount: row.right_active_count,
    snapshot,
  };
}

export function deleteMatchResult(id: number): boolean {
  const db = getDb();
  const res = db.prepare(`DELETE FROM matches WHERE id = ?`).run(id);
  return Number(res.changes) > 0;
}

/* ============================================================================
 * ACTIVITY & LOGIN AUDIT LOGS (SQLite-backed, auto-pruned at 500 entries)
 * ============================================================================ */

interface ActivityRow {
  id: number;
  created_at: number;
  actor: string;
  category: string;
  action: string;
  details: string | null;
  ip: string | null;
}

interface LoginRow {
  id: number;
  created_at: number;
  username: string;
  event: string;
  success: number;
  ip: string | null;
  user_agent: string | null;
}

export function logActivity(entry: {
  actor: string;
  category: string;
  action: string;
  details?: string | null;
  ip?: string | null;
}): void {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO activity_logs (created_at, actor, category, action, details, ip)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      Date.now(),
      entry.actor || "admin",
      entry.category || "SYSTEM",
      entry.action,
      entry.details ?? null,
      entry.ip ?? null
    );
    db.prepare(
      `DELETE FROM activity_logs
       WHERE id NOT IN (SELECT id FROM activity_logs ORDER BY created_at DESC LIMIT 500)`
    ).run();
  } catch (err) {
    console.error("[db] logActivity failed:", err);
  }
}

export function listActivityLogs(limit = 150): ActivityLogEntry[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, created_at, actor, category, action, details, ip
       FROM activity_logs
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(limit) as unknown as ActivityRow[];

  return rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    actor: r.actor,
    category: r.category,
    action: r.action,
    details: r.details,
    ip: r.ip,
  }));
}

export function clearActivityLogs(): void {
  const db = getDb();
  db.prepare(`DELETE FROM activity_logs`).run();
}

export function logLoginEvent(entry: {
  username: string;
  event: LoginLogEntry["event"];
  success: boolean;
  ip?: string | null;
  userAgent?: string | null;
}): void {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO login_logs (created_at, username, event, success, ip, user_agent)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      Date.now(),
      entry.username || "unknown",
      entry.event,
      entry.success ? 1 : 0,
      entry.ip ?? null,
      entry.userAgent ?? null
    );
    db.prepare(
      `DELETE FROM login_logs
       WHERE id NOT IN (SELECT id FROM login_logs ORDER BY created_at DESC LIMIT 500)`
    ).run();
  } catch (err) {
    console.error("[db] logLoginEvent failed:", err);
  }
}

export function listLoginLogs(limit = 150): LoginLogEntry[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, created_at, username, event, success, ip, user_agent
       FROM login_logs
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(limit) as unknown as LoginRow[];

  return rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    username: r.username,
    event:
      r.event === "LOGIN_SUCCESS" ||
      r.event === "LOGIN_FAILED" ||
      r.event === "LOGOUT"
        ? r.event
        : "LOGIN_SUCCESS",
    success: r.success === 1,
    ip: r.ip,
    userAgent: r.user_agent,
  }));
}

export function clearLoginLogs(): void {
  const db = getDb();
  db.prepare(`DELETE FROM login_logs`).run();
}
