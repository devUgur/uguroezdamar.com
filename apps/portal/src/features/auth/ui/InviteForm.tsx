"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Button, Input, Label } from "@ugur/ui";
import { acceptInvite } from "../actions";
import type { AuthFormState } from "../types";

/** Accepting an admin invite: the token comes from the link, the person chooses a password. */
export function InviteForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<AuthFormState, FormData>(acceptInvite, {});

  if (state.notice) {
    return (
      <div className="mx-auto mt-6 w-full max-w-sm space-y-4 text-center">
        <p role="status" className="text-sm text-foreground">{state.notice}</p>
        <Button asChild className="h-11 w-full font-semibold">
          <Link href="/login">Zur Anmeldung</Link>
        </Button>
      </div>
    );
  }

  return (
    <form action={action} className="mx-auto mt-6 flex w-full max-w-sm flex-col gap-3">
      <input type="hidden" name="token" value={token} />
      <div className="space-y-1">
        <Label htmlFor="invite-password" className="ml-1">Neues Passwort</Label>
        <Input id="invite-password" name="password" type="password" minLength={12} autoComplete="new-password" required className="h-11 px-4" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="invite-confirm" className="ml-1">Passwort wiederholen</Label>
        <Input id="invite-confirm" name="confirm" type="password" minLength={12} autoComplete="new-password" required className="h-11 px-4" />
      </div>
      <p className="ml-1 text-xs text-muted-foreground">Mindestens 12 Zeichen.</p>
      <p role="alert" aria-live="polite" className="ml-1 min-h-4 text-sm font-medium text-destructive">
        {state.error ?? (token ? null : "Der Link enthält keine Einladung.")}
      </p>
      <Button type="submit" disabled={pending || !token} className="h-11 w-full font-semibold">
        {pending ? "Wird angelegt …" : "Konto anlegen"}
      </Button>
    </form>
  );
}
