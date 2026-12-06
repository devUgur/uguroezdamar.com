"use client";

import { useRef, useState, useTransition } from "react";
import { Button, toast } from "@ugur/ui";
import { startGithubApp } from "../actions";

/** Fetches a fresh manifest and posts it to GitHub in the same tab: GitHub accepts it only as a form POST. */
export function CreateGithubApp() {
  const form = useRef<HTMLFormElement>(null);
  const [target, setTarget] = useState<{ action: string; manifest: string } | null>(null);
  const [pending, start] = useTransition();

  function create() {
    start(async () => {
      const result = await startGithubApp();
      if ("error" in result) {
        toast.error(result.error);
        return;
      }
      setTarget(result);
      // Submit after React has put action and manifest into the form.
      requestAnimationFrame(() => form.current?.submit());
    });
  }

  return (
    <>
      <form ref={form} method="post" action={target?.action} className="hidden" aria-hidden>
        <input type="hidden" name="manifest" value={target?.manifest ?? ""} readOnly />
      </form>
      <Button type="button" size="sm" onClick={create} disabled={pending || target !== null}>
        {pending || target ? "Weiter zu GitHub …" : "GitHub App anlegen"}
      </Button>
    </>
  );
}
