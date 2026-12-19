"use client";

import { useActionState } from "react";
import { Button, Input, Label } from "@ugur/ui";
import { signIn } from "../actions";
import type { AuthFormState } from "../types";

/** Sign-in for admins. Works without JavaScript too: the form posts to the server action. */
export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState<AuthFormState, FormData>(signIn, {});

  return (
    <form action={action} className="mx-auto mt-6 flex w-full max-w-sm flex-col gap-3">
      <input type="hidden" name="next" value={next ?? ""} />
      <div className="space-y-1">
        <Label htmlFor="login-email" className="ml-1">E-Mail</Label>
        <Input id="login-email" key={state.email} name="email" type="email" defaultValue={state.email} autoComplete="username" required className="h-11 px-4" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="login-password" className="ml-1">Passwort</Label>
        <Input id="login-password" name="password" type="password" autoComplete="current-password" required className="h-11 px-4" />
      </div>
      <p role="alert" aria-live="polite" className="ml-1 min-h-4 text-sm font-medium text-destructive">
        {state.error}
      </p>
      <Button type="submit" disabled={pending} className="h-11 w-full font-semibold">
        {pending ? "Wird geprüft …" : "Anmelden"}
      </Button>
    </form>
  );
}
