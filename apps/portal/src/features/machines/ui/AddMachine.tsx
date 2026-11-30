"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@ugur/ui";
import { createPairingCode, type PairingResult } from "../actions";
import { setupSteps } from "../setup";
import type { Stage } from "../types";
import { SetupSteps } from "./SetupSteps";

interface AddMachineProps {
  projects: { id: string; name: string }[];
  stage: Stage;
}

const field = "rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Adds a machine: a name, then the steps with the one-time code filled into the command. */
export function AddMachine({ projects, stage }: AddMachineProps) {
  const router = useRouter();
  const [pairing, setPairing] = useState<PairingResult | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(async () => setPairing(await createPairingCode(data)));
  };

  if (pairing?.code) {
    return (
      <div className="flex flex-col gap-5">
        <p role="status" className="max-w-prose text-sm text-muted-foreground">
          The code in step 2 works once and for ten minutes. It is shown only now.
        </p>
        <SetupSteps steps={setupSteps(pairing.code, stage)} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => router.refresh()}>
            Reload the list
          </Button>
          <Button type="button" variant="secondary" onClick={() => setPairing(null)}>
            Add another machine
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Name of the machine</span>
        <input name="name" required minLength={2} maxLength={60} placeholder="Desktop" autoComplete="off" className={field} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Works for</span>
        <select name="projectId" defaultValue="" className={field}>
          <option value="">All projects</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : "Show the steps"}
      </Button>
      {pairing?.error ? (
        <p role="alert" className="text-sm text-destructive md:col-span-3">
          {pairing.error}
        </p>
      ) : null}
    </form>
  );
}
