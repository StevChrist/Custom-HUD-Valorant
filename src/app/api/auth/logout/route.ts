import { NextResponse } from "next/server";
import { OVERLAY_READ_COOKIE, SESSION_COOKIE } from "@/lib/auth";
import { logActivity, logLoginEvent } from "@/lib/db";
import {
  getActorFromRequest,
  getClientIp,
  getUserAgent,
} from "@/lib/request-meta";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const actor = await getActorFromRequest(request);
  const ip = getClientIp(request);
  const userAgent = getUserAgent(request);
  logLoginEvent({
    username: actor,
    event: "LOGOUT",
    success: true,
    ip,
    userAgent,
  });
  logActivity({
    actor,
    category: "AUTH",
    action: "Signed out of Control Panel",
    ip,
  });

  const response = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } }
  );
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  response.cookies.set(OVERLAY_READ_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
