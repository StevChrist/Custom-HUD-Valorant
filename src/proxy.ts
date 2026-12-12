import { NextResponse, type NextRequest } from "next/server";
import {
  SESSION_COOKIE,
  verifyObsAccessKey,
  verifySignedToken,
} from "@/lib/auth";

const PUBLIC_PATHS = new Set([
  "/login",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/health",
  "/robots.txt",
]);

function extractObsKey(request: NextRequest): string | null {
  const fromQuery = request.nextUrl.searchParams.get("key");
  if (fromQuery) return fromQuery;

  const fromHeader = request.headers.get("x-overlay-key");
  if (fromHeader) return fromHeader;

  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  return null;
}

function withPrivacyHeaders(res: NextResponse, isOverlay: boolean): NextResponse {
  res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "same-origin");
  if (!isOverlay) {
    res.headers.set("X-Frame-Options", "SAMEORIGIN");
  }
  return res;
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const method = request.method.toUpperCase();
  const isOverlayPage = pathname.startsWith("/overlay/");
  const isApi = pathname.startsWith("/api/");

  const adminSession = await verifySignedToken(
    request.cookies.get(SESSION_COOKIE)?.value,
    "admin"
  );
  const isAdmin = Boolean(adminSession);

  // Already logged-in admin visiting /login -> send straight to requested target (or Control Panel)
  if (pathname === "/login" && isAdmin) {
    const nextParam = request.nextUrl.searchParams.get("next");
    const safeTarget =
      nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")
        ? nextParam
        : "/";
    return withPrivacyHeaders(
      NextResponse.redirect(new URL(safeTarget, request.url)),
      false
    );
  }

  if (PUBLIC_PATHS.has(pathname)) {
    return withPrivacyHeaders(NextResponse.next(), false);
  }

  const providedKey = extractObsKey(request);
  const hasValidKey = verifyObsAccessKey(providedKey);

  // 1. OBS Overlay Pages (/overlay/agent-pick, /overlay/in-game, /overlay/after-match)
  // Directly accessible by OBS Browser Source without login (read-only visual overlays!)
  if (isOverlayPage) {
    return withPrivacyHeaders(NextResponse.next(), true);
  }

  // 2. OBS Read-Only APIs (SSE stream, catalog, uploaded logos, GET state)
  // Directly readable so OBS Browser Sources render cleanly without login!
  const isOverlayReadApi =
    method === "GET" &&
    (pathname === "/api/stream" ||
      pathname === "/api/valorant" ||
      pathname === "/api/state" ||
      pathname.startsWith("/api/uploads/"));

  if (isOverlayReadApi) {
    return withPrivacyHeaders(NextResponse.next(), true);
  }

  // 3. Vision Engine Telemetry Endpoints (feeder.py uses X-Overlay-Key header or Admin cookie)
  const isTelemetryApi =
    method === "POST" &&
    (pathname === "/api/agent-pick/telemetry" ||
      pathname === "/api/ingame/telemetry" ||
      pathname === "/api/lobby/telemetry");

  if (isTelemetryApi) {
    if (isAdmin || hasValidKey) {
      return withPrivacyHeaders(NextResponse.next(), false);
    }
    return withPrivacyHeaders(
      NextResponse.json({ error: "Unauthorized telemetry key" }, { status: 401 }),
      false
    );
  }

  // 4. Everything else (Control Panel /, /control, Admin APIs) requires ADMIN LOGIN
  if (isAdmin) {
    return withPrivacyHeaders(NextResponse.next(), false);
  }

  if (isApi) {
    return withPrivacyHeaders(
      NextResponse.json({ error: "Authentication required" }, { status: 401 }),
      false
    );
  }

  const loginUrl = new URL("/login", request.url);
  if (pathname !== "/") {
    loginUrl.searchParams.set("next", `${pathname}${search}`);
  }
  return withPrivacyHeaders(NextResponse.redirect(loginUrl), false);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|icon\\.svg|robots\\.txt).*)",
  ],
};
