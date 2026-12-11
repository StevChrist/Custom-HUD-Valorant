import { NextResponse, type NextRequest } from "next/server";
import { getAuthConfig, SESSION_COOKIE, verifySignedToken } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const session = await verifySignedToken(
    request.cookies.get(SESSION_COOKIE)?.value,
    "admin"
  );
  if (!session) {
    return NextResponse.json(
      { authenticated: false },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  const cfg = getAuthConfig();
  return NextResponse.json(
    {
      authenticated: true,
      username: session.subject,
      obsAccessKey: cfg.obsAccessKey,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
