"use client";

import { useRef, useState, useTransition } from "react";
import { startGithubApp } from "../github-app-actions";

/**
 * "GitHub App anlegen": fetches a fresh manifest and state, then posts them to GitHub in the same tab. GitHub only
 * accepts the manifest as a form POST, which is why this one button needs the browser.
 */
export function CreateGithubApp() {
  const form = useRef<HTMLFormElement>(null);
  const [target, setTarget] = useState<{ action: string; manifest: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function start() {
    setError(null);
    startTransition(async () => {
      const result = await startGithubApp();
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setTarget(result);
      // Submit after React has rendered the action and the manifest into the form.
      requestAnimationFrame(() => form.current?.submit());
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <form ref={form} method="post" action={target?.action} className="hidden" aria-hidden="true">
        <input type="hidden" name="manifest" value={target?.manifest ?? ""} readOnly />
      </form>
      <button
        type="button"
        onClick={start}
        disabled={pending || target !== null}
        className="self-start rounded-md border border-border bg-foreground px-3 py-1.5 text-sm text-background transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
      >
        {pending || target ? "Weiter zu GitHub …" : "GitHub App anlegen"}
      </button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
