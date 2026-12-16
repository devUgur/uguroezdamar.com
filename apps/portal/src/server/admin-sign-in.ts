import "server-only";

import {
  env,
  createAdminSession,
  recordFailedLoginAttempt,
  countRecentFailedLoginAttempts,
  clearLoginAttempts,
  getAdminByEmail,
  verifyPassword,
  upgradeAdminPasswordHash,
  recordAdminLogin,
  AdminLoginSchema,
  AcceptAdminInviteSchema,
  acceptAdminInvite,
} from "@ugur/server";

const MAX_ATTEMPTS = 5;
const WINDOW_SECONDS = 900;
const INVALID = "E-Mail oder Passwort stimmt nicht.";

export type SignInResult = { ok: true; sessionId: string; maxAgeSeconds: number } | { ok: false; error: string };

/** The same answer for an unknown address, an invited account and a wrong password: nothing tells which it was. */
async function refuse(ip: string): Promise<SignInResult> {
  await recordFailedLoginAttempt(ip);
  return { ok: false, error: INVALID };
}

/**
 * Checks an admin's credentials, with at most five failed attempts per address in 15 minutes, and opens a session.
 * Throws only on an internal error; the caller sets the cookie.
 */
export async function signInAdmin(input: { email: unknown; password: unknown; ip: string; userAgent?: string }): Promise<SignInResult> {
  const parsed = AdminLoginSchema.safeParse({ email: input.email, password: input.password });
  if (!parsed.success) return { ok: false, error: INVALID };
  const { ip } = input;
  if ((await countRecentFailedLoginAttempts(ip, WINDOW_SECONDS)) >= MAX_ATTEMPTS) {
    return { ok: false, error: "Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen." };
  }
  const admin = await getAdminByEmail(parsed.data.email);
  // Invited accounts set their password through the single-use invite; until then they cannot sign in.
  if (!admin || admin.status !== "active" || !admin.passwordHash) return refuse(ip);
  const check = await verifyPassword(parsed.data.password, admin.passwordHash);
  if (!check.valid) return refuse(ip);
  if (check.needsRehash) await upgradeAdminPasswordHash(admin.id, admin.passwordHash, parsed.data.password);
  await clearLoginAttempts(ip);
  const session = await createAdminSession({ adminId: admin.id, email: admin.email, userAgent: input.userAgent, ip });
  await recordAdminLogin(admin.id);
  return { ok: true, sessionId: session.id, maxAgeSeconds: env.ADMIN_SESSION_TTL_SECONDS };
}

const INVITE_ERRORS: Record<string, string> = {
  "Invalid token": "Diese Einladung gibt es nicht.",
  "Token already used": "Diese Einladung wurde schon angenommen.",
  "Token expired": "Diese Einladung ist abgelaufen.",
  "Token already used or expired": "Diese Einladung wurde schon angenommen oder ist abgelaufen.",
  "Admin already exists": "Für diese E-Mail-Adresse gibt es schon ein Konto.",
};

/** Accepts an admin invite: the account gets its password. Throws only on an internal error. */
export async function acceptInviteWith(token: unknown, password: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!token) return { ok: false, error: "Der Link enthält keine Einladung." };
  const parsed = AcceptAdminInviteSchema.safeParse({ token, password });
  if (!parsed.success) return { ok: false, error: "Das Passwort braucht mindestens 12 Zeichen." };
  const result = await acceptAdminInvite(parsed.data.token, parsed.data.password);
  if (!result.ok) return { ok: false, error: INVITE_ERRORS[result.error ?? ""] ?? "Die Einladung konnte nicht angenommen werden." };
  return { ok: true };
}
