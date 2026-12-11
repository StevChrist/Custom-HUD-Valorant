import { NextResponse, type NextRequest } from "next/server";
import {
  clearActivityLogs,
  clearLoginLogs,
  listActivityLogs,
  listLoginLogs,
  logActivity,
} from "@/lib/db";
import { getActorFromRequest, getClientIp } from "@/lib/request-meta";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const type = request.nextUrl.searchParams.get("type") || "all";
    const limitRaw = Number(request.nextUrl.searchParams.get("limit") || "150");
    const limit = Number.isFinite(limitRaw)
      ? Math.max(10, Math.min(500, Math.trunc(limitRaw)))
      : 150;

    return NextResponse.json(
      {
        activityLogs:
          type === "login" ? undefined : listActivityLogs(limit),
        loginLogs:
          type === "activity" ? undefined : listLoginLogs(limit),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/logs] GET failed:", err);
    return NextResponse.json(
      { error: "Failed to read audit logs" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      category?: string;
      action?: string;
      details?: string;
    };
    const action = (body.action || "").trim().slice(0, 180);
    if (!action) {
      return NextResponse.json({ error: "Missing action" }, { status: 400 });
    }
    const category = (body.category || "ERROR").trim().toUpperCase().slice(0, 32);
    const details =
      typeof body.details === "string" && body.details.trim()
        ? body.details.trim().slice(0, 400)
        : null;
    const actor = await getActorFromRequest(request);
    logActivity({
      actor,
      category,
      action,
      details,
      ip: getClientIp(request),
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[api/logs] POST failed:", err);
    return NextResponse.json({ error: "Failed to write log" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const type = request.nextUrl.searchParams.get("type") || "activity";
    const actor = await getActorFromRequest(request);
    const ip = getClientIp(request);

    if (type === "login") {
      clearLoginLogs();
      logActivity({
        actor,
        category: "SETTINGS",
        action: "Cleared Login Activity log",
        ip,
      });
    } else {
      clearActivityLogs();
      logActivity({
        actor,
        category: "SETTINGS",
        action: "Cleared Activity Log",
        ip,
      });
    }

    return NextResponse.json(
      {
        ok: true,
        activityLogs: listActivityLogs(150),
        loginLogs: listLoginLogs(150),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[api/logs] DELETE failed:", err);
    return NextResponse.json(
      { error: "Failed to clear logs" },
      { status: 500 }
    );
  }
}
