import { NextResponse, type NextRequest } from "next/server";
import {
  createSignedToken,
  SESSION_COOKIE,
  verifyCredentials,
} from "@/lib/auth";
import { logActivity, logLoginEvent } from "@/lib/db";
import { getClientIp, getUserAgent } from "@/lib/request-meta";

export const dynamic = "force-dynamic";

function isSecureRequest(request: NextRequest): boolean {
  const forwarded = request.headers.get("x-forwarded-proto");
  if (forwarded) return forwarded.split(",")[0].trim() === "https";
  return request.nextUrl.protocol === "https:";
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      username?: string;
      password?: string;
    };

    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    const ip = getClientIp(request);
    const userAgent = getUserAgent(request);

    if (!verifyCredentials(username, password)) {
      logLoginEvent({
        username: username || "(empty)",
        event: "LOGIN_FAILED",
        success: false,
        ip,
        userAgent,
      });
      return NextResponse.json(
        { error: "Invalid username or password." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    logLoginEvent({
      username,
      event: "LOGIN_SUCCESS",
      success: true,
      ip,
      userAgent,
    });
    logActivity({
      actor: username,
      category: "AUTH",
      action: `Signed in to Control Panel`,
      details: userAgent.slice(0, 90),
      ip,
    });

    const ttlSeconds = 60 * 60 * 24 * 7; // 7 days
    const token = await createSignedToken("admin", username, ttlSeconds);

    const response = NextResponse.json(
      { ok: true, username },
      { headers: { "Cache-Control": "no-store" } }
    );
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecureRequest(request),
      path: "/",
      maxAge: ttlSeconds,
    });
    return response;
  } catch {
    return NextResponse.json(
      { error: "Invalid login payload." },
      { status: 400 }
    );
  }
}
