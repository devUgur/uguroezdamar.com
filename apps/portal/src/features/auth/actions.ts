"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { safeNextPath } from "@ugur/core";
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
import type { AuthFormState } from "./types";

const MAX_ATTEMPTS = 5;
const WINDOW_SECONDS = 900;
const INVALID = "E-Mail oder Passwort stimmt nicht.";

/** The same answer for an unknown address, an invited account and a wrong password: nothing tells which it was. */
async function refuse(ip: string): Promise<{ refused: AuthFormState }> {
  await recordFailedLoginAttempt(ip);
  return { refused: { error: INVALID } };
}

type Checked = { admin: { adminId: string; email: string } } | { refused: AuthFormState };

async function checkCredentials(email: string, password: string, ip: string): Promise<Checked> {
  if ((await countRecentFailedLoginAttempts(ip, WINDOW_SECONDS)) >= MAX_ATTEMPTS) {
    return { refused: { error: "Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen." } };
  }
  const admin = await getAdminByEmail(email);
  // Invited accounts set their password through the single-use invite; until then they cannot sign in.
  if (!admin || admin.status !== "active" || !admin.passwordHash) return refuse(ip);
  const check = await verifyPassword(password, admin.passwordHash);
  if (!check.valid) return refuse(ip);
  if (check.needsRehash) await upgradeAdminPasswordHash(admin.id, admin.passwordHash, password);
  return { admin: { adminId: admin.id, email: admin.email } };
}

/** Signs an admin in and continues to `next`, which may only be a path of the portal itself. */
export async function signIn(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const parsed = AdminLoginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  const email = String(formData.get("email") ?? "");
  if (!parsed.success) return { error: INVALID, email };

  const request = await headers();
  const ip = request.get("x-forwarded-for") ?? request.get("x-real-ip") ?? "unknown";
  try {
    const checked = await checkCredentials(parsed.data.email, parsed.data.password, ip);
    if ("refused" in checked) return { ...checked.refused, email };
    await clearLoginAttempts(ip);
    const session = await createAdminSession({ ...checked.admin, userAgent: request.get("user-agent") ?? undefined, ip });
    await recordAdminLogin(checked.admin.adminId);
    (await cookies()).set("admin_session", session.id, {
      httpOnly: true,
      path: "/",
      maxAge: env.ADMIN_SESSION_TTL_SECONDS,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
    });
  } catch {
    console.error("Admin login failed due to an internal error");
    return { error: "Die Anmeldung ist gerade nicht möglich. Bitte später erneut versuchen.", email };
  }
  redirect(safeNextPath(String(formData.get("next") ?? "")));
}

const INVITE_ERRORS: Record<string, string> = {
  "Invalid token": "Diese Einladung gibt es nicht.",
  "Token already used": "Diese Einladung wurde schon angenommen.",
  "Token expired": "Diese Einladung ist abgelaufen.",
  "Token already used or expired": "Diese Einladung wurde schon angenommen oder ist abgelaufen.",
  "Admin already exists": "Für diese E-Mail-Adresse gibt es schon ein Konto.",
};

/** Accepts an admin invite: the account gets its password and can sign in afterwards. */
export async function acceptInvite(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const password = String(formData.get("password") ?? "");
  if (password !== String(formData.get("confirm") ?? "")) return { error: "Die beiden Passwörter stimmen nicht überein." };
  if (!formData.get("token")) return { error: "Der Link enthält keine Einladung." };
  const parsed = AcceptAdminInviteSchema.safeParse({ token: formData.get("token"), password });
  if (!parsed.success) return { error: "Das Passwort braucht mindestens 12 Zeichen." };
  try {
    const result = await acceptAdminInvite(parsed.data.token, parsed.data.password);
    if (!result.ok) return { error: INVITE_ERRORS[result.error ?? ""] ?? "Die Einladung konnte nicht angenommen werden." };
  } catch {
    console.error("Admin invite acceptance failed due to an internal error");
    return { error: "Die Einladung konnte nicht angenommen werden. Bitte später erneut versuchen." };
  }
  return { notice: "Konto angelegt. Du kannst dich jetzt anmelden." };
}
