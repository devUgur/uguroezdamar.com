"use client";

import { useEffect } from "react";

/** Nobody is signed in: the sign-in through the portal leads back to exactly this address. */
export function SignIn() {
  useEffect(() => {
    window.location.replace(`/auth/login?next=${encodeURIComponent(`${window.location.pathname}${window.location.search}`)}`);
  }, []);
  return (
    <p role="status" className="p-8 text-sm text-muted-foreground">
      Anmeldung über das Portal …{" "}
      <a href="/auth/login" className="underline underline-offset-4">
        Weiter
      </a>
    </p>
  );
}
