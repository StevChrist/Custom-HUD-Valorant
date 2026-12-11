import fs from "node:fs";
import path from "node:path";

/**
 * Resolves the true public origin behind Cloudflare Tunnel / reverse proxies
 * so downloaded OCR batch scripts always point to the real public HTTPS URL.
 */
export function resolvePublicOrigin(
  request: Request,
  explicitOrigin?: string | null
): string {
  if (explicitOrigin) {
    try {
      const parsed = new URL(explicitOrigin);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.origin;
      }
    } catch {
      // fall through to headers
    }
  }

  const fwdProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const fwdHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = fwdHost || request.headers.get("host")?.trim();

  if (host) {
    const isLocalHost =
      host.startsWith("localhost") ||
      host.startsWith("127.0.0.1") ||
      host.startsWith("192.168.") ||
      host.startsWith("100.");
    const proto = fwdProto || (isLocalHost ? "http" : "https");
    return `${proto}://${host}`;
  }

  return new URL(request.url).origin;
}

/**
 * Escapes double-quotes / percent signs safely for Windows .bat SET / quoted args.
 */
export function sanitizeBatchValue(raw: string, maxLen = 128): string {
  return raw
    .replace(/[\r\n"&|<>^`]/g, "")
    .replace(/%/g, "%%")
    .trim()
    .slice(0, maxLen);
}

/**
 * Locates the vision-reader source directory (works both in dev workspace and Docker standalone).
 */
export function resolveVisionReaderDir(): string {
  const candidates = [
    path.join(process.cwd(), "vision-reader"),
    path.resolve(process.cwd(), "..", "vision-reader"),
    "/app/vision-reader",
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "feeder.py"))) {
      return dir;
    }
  }
  return candidates[0];
}
