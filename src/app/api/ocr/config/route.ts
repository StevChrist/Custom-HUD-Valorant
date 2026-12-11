import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getAuthConfig } from "@/lib/auth";
import {
  resolvePublicOrigin,
  resolveVisionReaderDir,
} from "@/lib/ocr-kit";

export const dynamic = "force-dynamic";

/**
 * Authenticated-only endpoint (protected by src/proxy.ts) returning live OCR connection config
 * so any authorized operator/friend can view/copy the exact Server URL & Access Key or download the ZIP.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const serverUrl = resolvePublicOrigin(request, searchParams.get("origin"));
  const { obsAccessKey } = getAuthConfig();
  const visionDir = resolveVisionReaderDir();
  const kitReady =
    fs.existsSync(path.join(visionDir, "feeder.py")) &&
    fs.existsSync(path.join(visionDir, "requirements.txt"));

  return NextResponse.json(
    {
      serverUrl,
      obsAccessKey,
      kitReady,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
