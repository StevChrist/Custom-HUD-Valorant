import { NextResponse } from "next/server";
import {
  deleteMatchResult,
  getLatestMatchResult,
  getMatchResultById,
  listMatchResults,
  logActivity,
} from "@/lib/db";
import { getActorFromRequest, getClientIp } from "@/lib/request-meta";
import { updateOverlayState } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return NextResponse.json({ error: "Invalid match ID" }, { status: 400 });
  }

  const record = getMatchResultById(numericId);
  if (!record) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }

  return NextResponse.json(
    { record },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return NextResponse.json({ error: "Invalid match ID" }, { status: 400 });
  }

  const record = getMatchResultById(numericId);
  if (!record) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }

  const state = updateOverlayState((curr) => ({
    ...curr,
    afterMatchMode: "auto-db",
    activeMatchId: record.id,
    afterMatchSnapshot: record.snapshot,
  }));

  return NextResponse.json(
    { record, state },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return NextResponse.json({ error: "Invalid match ID" }, { status: 400 });
  }

  const existing = getMatchResultById(numericId);
  deleteMatchResult(numericId);
  const latest = getLatestMatchResult();

  const actor = await getActorFromRequest(request);
  logActivity({
    actor,
    category: "HISTORY",
    action: `Deleted archived Match #${numericId}`,
    details: existing
      ? `${existing.leftTeamName} ${existing.leftScore}–${existing.rightScore} ${existing.rightTeamName} (${existing.mapName})`
      : null,
    ip: getClientIp(request),
  });

  updateOverlayState((curr) => {
    if (curr.activeMatchId !== numericId) return curr;
    return {
      ...curr,
      activeMatchId: latest?.id ?? null,
      afterMatchSnapshot: latest?.snapshot ?? null,
    };
  });

  return NextResponse.json(
    { ok: true, matches: listMatchResults(30) },
    { headers: { "Cache-Control": "no-store" } }
  );
}
