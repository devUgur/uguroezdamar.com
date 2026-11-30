import Form from "next/form";
import { Button, Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Box, Nothing } from "@/src/ui/parts";
import { reindexKnowledge } from "../actions";
import type { ProjectDetail } from "../queries";

const JOB = { queued: "wartet", running: "läuft", done: "fertig", failed: "fehlgeschlagen" } as const;
const date = (seconds: number | null) => (seconds ? new Date(seconds * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" }) : "noch nie");

/** The knowledge index of a project, a search against it, and each agent's working memory. */
export function Knowledge({ projectId, data }: { projectId: string; data: Pick<ProjectDetail, "knowledge" | "memory" | "query" | "hits" | "canManage"> }) {
  const { knowledge, memory, query, hits, canManage } = data;
  const job = knowledge?.job;
  return (
    <div className="flex flex-col gap-3">
      <Box className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm">
          <p>
            {knowledge?.sources ?? 0} Quellen, {knowledge?.chunks ?? 0} Abschnitte, zuletzt {date(knowledge?.lastIndexedAt ?? null)}
          </p>
          <p className={job?.status === "failed" ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
            {job ? `Letzter Lauf ${JOB[job.status]}: ${job.indexed} neu, ${job.skipped} unverändert${job.vectorsMissing ? ", Vektoren fehlen noch" : ""}${job.error ? `, ${job.error}` : ""}` : "Noch nicht indexiert."}
          </p>
        </div>
        {canManage ? (
          <ActionForm action={reindexKnowledge} values={{ projectId }}>
            <Submit variant="outline">Aktualisieren</Submit>
          </ActionForm>
        ) : null}
      </Box>
      <Form action={`/settings/projects/${projectId}`} scroll={false} role="search" className="flex gap-2">
        <Input name="q" defaultValue={query} placeholder="Im Wissen suchen" aria-label="Im Wissen suchen" className="h-9" />
        <Button type="submit" variant="outline" size="sm" className="h-9">
          Suchen
        </Button>
      </Form>
      {query && !hits.length ? <Nothing>Keine Treffer für „{query}“.</Nothing> : null}
      {hits.map((hit) => (
        <Box key={hit.chunkId} className="flex flex-col gap-1 text-sm">
          <span className="font-mono text-xs text-muted-foreground">{hit.source.replace(/^file:/, "")}</span>
          {hit.heading ? <span className="font-medium">{hit.heading}</span> : null}
          <span className="line-clamp-4 whitespace-pre-wrap text-muted-foreground">{hit.text}</span>
        </Box>
      ))}
      {memory.map((entry) => (
        <details key={entry.agentId} className="rounded-lg border border-border/60 bg-card/60 text-sm">
          <summary className="cursor-pointer px-4 py-2.5">
            Gedächtnis: {entry.agent} <span className="text-xs text-muted-foreground">Version {entry.version}, {date(entry.updatedAt)}</span>
          </summary>
          <p className="border-t border-border/60 p-4 whitespace-pre-wrap text-muted-foreground">{entry.content}</p>
        </details>
      ))}
    </div>
  );
}
