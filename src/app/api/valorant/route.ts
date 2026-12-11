import { NextResponse } from "next/server";
import { getValorantCatalog } from "@/lib/valorant";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const catalog = await getValorantCatalog(false);
    return NextResponse.json(catalog, {
      headers: { "Cache-Control": "public, max-age=300" },
    });
  } catch (err) {
    console.error("[api/valorant] GET failed:", err);
    return NextResponse.json(
      { error: "Failed to load Valorant agents and maps" },
      { status: 502 }
    );
  }
}

export async function POST() {
  try {
    const catalog = await getValorantCatalog(true);
    return NextResponse.json(catalog, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[api/valorant] POST sync failed:", err);
    return NextResponse.json(
      { error: "Failed to sync from valorant-api.com" },
      { status: 502 }
    );
  }
}
