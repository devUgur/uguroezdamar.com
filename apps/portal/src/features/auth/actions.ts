"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { safeNextPath } from "@ugur/core";
import { acceptInviteWith, signInAdmin } from "@/src/server/admin-sign-in";
import type { AuthFormState } from "./types";

/** Signs an admin in and continues to `next`, which may only be a path of the portal itself. */
export async function signIn(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "");
  const request = await headers();
  try {
    const result = await signInAdmin({
      email,
      password: formData.get("password"),
      ip: request.get("x-forwarded-for") ?? request.get("x-real-ip") ?? "unknown",
      userAgent: request.get("user-agent") ?? undefined,
    });
    if (!result.ok) return { error: result.error, email };
    (await cookies()).set("admin_session", result.sessionId, {
      httpOnly: true,
      path: "/",
      maxAge: result.maxAgeSeconds,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
    });
  } catch {
    console.error("Admin login failed due to an internal error");
    return { error: "Die Anmeldung ist gerade nicht möglich. Bitte später erneut versuchen.", email };
  }
  redirect(safeNextPath(String(formData.get("next") ?? "")));
}

/** Accepts an admin invite: the account gets its password and can sign in afterwards. */
export async function acceptInvite(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const password = String(formData.get("password") ?? "");
  if (password !== String(formData.get("confirm") ?? "")) return { error: "Die beiden Passwörter stimmen nicht überein." };
  try {
    const result = await acceptInviteWith(formData.get("token"), password);
    if (!result.ok) return { error: result.error };
  } catch {
    console.error("Admin invite acceptance failed due to an internal error");
    return { error: "Die Einladung konnte nicht angenommen werden. Bitte später erneut versuchen." };
  }
  return { notice: "Konto angelegt. Du kannst dich jetzt anmelden." };
}
