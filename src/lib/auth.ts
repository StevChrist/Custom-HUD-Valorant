const encoder = new TextEncoder();

export const SESSION_COOKIE = "val_obs_session";
export const OVERLAY_READ_COOKIE = "val_obs_overlay_read";

export type AuthRole = "admin" | "overlay";

export interface AuthConfig {
  username: string;
  password: string;
  secret: string;
  obsAccessKey: string;
}

export function getAuthConfig(): AuthConfig {
  return {
    username: process.env.AUTH_USERNAME || "admin",
    password: process.env.AUTH_PASSWORD || "admin",
    secret:
      process.env.AUTH_SECRET ||
      "local-dev-hmac-secret-change-in-production",
    obsAccessKey: process.env.OBS_ACCESS_KEY || "local-dev-obs-access-key",
  };
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bytesA = encoder.encode(a);
  const bytesB = encoder.encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diff === 0;
}

export function verifyCredentials(username: string, password: string): boolean {
  const cfg = getAuthConfig();
  const userOk = timingSafeEqualStr(username.trim(), cfg.username);
  const passOk = timingSafeEqualStr(password, cfg.password);
  return userOk && passOk;
}

export function verifyObsAccessKey(candidate: string | null | undefined): boolean {
  if (!candidate) return false;
  const cfg = getAuthConfig();
  return timingSafeEqualStr(candidate.trim(), cfg.obsAccessKey);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function computeHmacSignature(
  secret: string,
  payload: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return bytesToBase64Url(new Uint8Array(sigBuf));
}

export async function createSignedToken(
  role: AuthRole,
  subject: string,
  ttlSeconds: number
): Promise<string> {
  const cfg = getAuthConfig();
  const expiresAt = Date.now() + ttlSeconds * 1000;
  const safeSub = subject.replace(/[^a-zA-Z0-9._-]/g, "");
  const payload = `${role}.${safeSub}.${expiresAt}`;
  const sig = await computeHmacSignature(cfg.secret, payload);
  return `${payload}.${sig}`;
}

export async function verifySignedToken(
  token: string | undefined | null,
  expectedRole?: AuthRole
): Promise<{ role: AuthRole; subject: string } | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [role, subject, expStr, providedSig] = parts;
  if (role !== "admin" && role !== "overlay") return null;
  if (expectedRole && role !== expectedRole) return null;

  const expiresAt = Number(expStr);
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return null;

  const cfg = getAuthConfig();
  const payload = `${role}.${subject}.${expStr}`;
  const expectedSig = await computeHmacSignature(cfg.secret, payload);
  if (!timingSafeEqualStr(providedSig, expectedSig)) return null;

  return { role, subject };
}
