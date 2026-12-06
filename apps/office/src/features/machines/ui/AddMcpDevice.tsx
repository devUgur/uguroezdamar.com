"use client";

import { startTransition, useActionState } from "react";
import { Button, Input, Spinner } from "@ugur/ui";
import { CopyBlock } from "@/src/ui/CopyBlock";
import { Labeled, Notice } from "@/src/ui/parts";
import { addMcpDevice } from "../actions";

/** Adds an MCP device and shows its connect command once; the token is in no other place the Office keeps. */
export function AddMcpDevice() {
  const [state, submit, pending] = useActionState(addMcpDevice, null);
  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex flex-wrap items-end gap-3"
        aria-label="MCP-Gerät hinzufügen"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          startTransition(() => submit(data));
        }}
      >
        <Labeled label="Name des Geräts" className="min-w-0 flex-1">
          <Input name="name" required maxLength={60} placeholder="z. B. Laptop · Claude Code" />
        </Labeled>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? <Spinner /> : null}
          Gerät hinzufügen
        </Button>
      </form>
      {state && !state.ok ? <Notice tone="error">{state.message}</Notice> : null}
      {state?.command ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">Im Terminal des Geräts ausführen. Das Token steht nur hier und nur jetzt; geht es verloren, widerrufe das Gerät und lege es neu an.</p>
          <CopyBlock command={state.command} label="Befehl für Claude Code" />
        </div>
      ) : null}
    </div>
  );
}
