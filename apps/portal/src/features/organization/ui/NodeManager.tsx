"use client";

import { useState, type FormEvent } from "react";
import type { ExecutionNode } from "../types";
import { createNodeEnrollment, revokeExecutionNode } from "../actions";

const field = "mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm";
const label = "block text-sm font-medium";

export function NodeManager({ nodes, projects, environment, error }: {
  nodes: ExecutionNode[];
  projects: { id: string; name: string }[];
  environment: "dev" | "prod";
  error: string | null;
}) {
  const [pairing, setPairing] = useState<{ code: string; expiresAt: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function createPairing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setPairing(null);
    setMessage(null);
    const result = await createNodeEnrollment(new FormData(event.currentTarget));
    setBusy(false);
    if (result.error) setMessage(result.error);
    else if (result.code && result.expiresAt) setPairing({ code: result.code, expiresAt: result.expiresAt });
  }

  return <section className="flex flex-col gap-4 rounded-lg border border-border bg-card p-5" aria-labelledby="nodes-title">
    <div>
      <p className="font-mono text-xs uppercase tracking-wide text-muted-foreground">Execution Nodes · {environment}</p>
      <h2 id="nodes-title" className="mt-1 font-serif text-xl">Lokale Ausführungs-Nodes</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">Ein Node gilt für alle Projekte oder nur für eines. Pairing registriert nur eine Geräteidentität; Aufgaben führt er erst aus, wenn die Sandbox freigegeben ist.</p>
    </div>
    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    {message ? <p role="alert" className="text-sm text-destructive">{message}</p> : null}
    {projects.length ? <form onSubmit={createPairing} className="grid gap-3 rounded-md border border-border p-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
      <label className={label}>Gerätename<input className={field} name="name" required maxLength={100} placeholder="z. B. lokaler GPU-Rechner" /></label>
      <label className={label}>Projekt<select className={field} name="projectId" defaultValue=""><option value="">Alle Projekte</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
      <button disabled={busy} className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">{busy ? "Code wird erstellt …" : "Pairing-Code erstellen"}</button>
    </form> : <p className="text-sm text-muted-foreground">Zum Pairing muss zuerst mindestens ein Projekt registriert sein.</p>}
    {pairing ? <div className="rounded-md border border-border p-4" role="status">
      <p className="text-sm font-medium">Einmaliger Code · gültig bis {new Date(pairing.expiresAt * 1000).toLocaleTimeString("de-DE")}</p>
      <code className="mt-2 block select-all break-all rounded bg-muted p-3 font-mono text-sm">{pairing.code}</code>
      <p className="mt-2 text-xs text-muted-foreground">Der Code wird nur jetzt angezeigt. Auf dem Zielgerät `pnpm ugur node pair --stage {environment}` starten und Code sowie eine eigene Passphrase in den verdeckten Prompts eingeben. Danach `pnpm ugur node connect &lt;Geräte-ID&gt; --stage {environment}` starten. Ein verbundener Node prüft Code im Container (`code_verify`) und setzt Tickets mit Claude Code um, wenn ein Coder-Token hinterlegt ist und das Projekt auf Autonomie „hoch“ oder „max“ steht.</p>
    </div> : null}
    <ul className="divide-y divide-border rounded-md border border-border">
      {nodes.length ? nodes.map((node) => <li key={node.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
        <div>
          <p className="font-medium">{node.name}</p>
          <p className="text-xs text-muted-foreground">{node.projectId ?? "Alle Projekte"} · {node.status} · zuletzt gesehen {node.lastSeenAt ? new Date(node.lastSeenAt * 1000).toLocaleString("de-DE") : "noch nie"}</p>
          {node.capabilities.host ? <p className="mt-1 text-xs text-muted-foreground">{node.capabilities.host.platform} / {node.capabilities.host.architecture} · {node.capabilities.host.logicalCpus ?? "?"} CPUs · {node.capabilities.host.memoryBytes ? `${(node.capabilities.host.memoryBytes / 1024 ** 3).toFixed(1)} GiB RAM` : "RAM unbekannt"} · {node.capabilities.containers?.available ? node.capabilities.containers.rootless ? "rootless Container verfügbar" : "Container verfügbar, nicht rootless" : "kein Container-Runtime"}</p> : null}
          {node.capabilities.gpus?.length ? <p className="text-xs text-muted-foreground">GPU: {node.capabilities.gpus.join(", ")}</p> : null}
          {node.capabilities.localModelServices?.length ? <p className="text-xs text-muted-foreground">Modelle: {node.capabilities.localModelServices.map((service) => `${service.name} (${service.models.length})`).join(", ")}</p> : null}
        </div>
        {node.status !== "revoked" ? <form action={revokeExecutionNode} onSubmit={(event) => { if (!window.confirm(`Zugang von „${node.name}“ widerrufen?`)) event.preventDefault(); }}><input type="hidden" name="id" value={node.id} /><button className="rounded-md border border-border px-3 py-2 text-sm hover:bg-accent">Zugang widerrufen</button></form> : <span className="text-xs text-muted-foreground">widerrufen</span>}
      </li>) : <li className="p-3 text-sm text-muted-foreground">Noch keine Nodes registriert.</li>}
    </ul>
  </section>;
}
