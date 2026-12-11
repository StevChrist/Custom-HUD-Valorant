import { NextResponse } from "next/server";
import {
  getLatestMatchResult,
  listMatchResults,
  saveMatchResult,
} from "@/lib/db";
import { getOverlayState, updateOverlayState } from "@/lib/store";
import { getValorantCatalog } from "@/lib/valorant";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const matches = listMatchResults(100);
    const latest = getLatestMatchResult();
    return NextResponse.json(
      { matches, latest },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/matches] GET failed:", err);
    return NextResponse.json(
      { error: "Failed to query match history database" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      source?: "auto-vision" | "auto-score" | "manual";
      activate?: boolean;
    };

    const current = getOverlayState();
    let mapName = "MAP";
    try {
      const catalog = await getValorantCatalog(false);
      const targetMapId = current.afterMatchMapId || current.mapId;
      const found = catalog.maps.find((m) => m.uuid === targetMapId);
      if (found) mapName = found.displayName;
    } catch {
      // keep fallback
    }

    const record = saveMatchResult(current, mapName, body.source ?? "manual");

    if (body.activate !== false) {
      updateOverlayState((curr) => ({
        ...curr,
        afterMatchMode: "auto-db",
        activeMatchId: record.id,
        afterMatchSnapshot: record.snapshot,
      }));
    }

    return NextResponse.json(
      { record, matches: listMatchResults(100) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/matches] POST failed:", err);
    return NextResponse.json(
      { error: "Failed to save match result" },
      { status: 500 }
    );
  }
}
