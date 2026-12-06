import { ExternalLinkIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import { short } from "@/src/lib/time";
import { PREVIEW_STALE_DAYS as STALE_DAYS } from "@/src/ui/environment";
import type { TaskPreview } from "../../types";


/** What the preview shows: the newest commit, an older one while the new one deploys, or one that failed. */
export function previewNote(preview: TaskPreview, now = Date.now()): string {
  if (preview.state === "failed") return "letzte Auslieferung fehlgeschlagen";
  if (preview.state === "pending") return "wird ausgeliefert";
  if (!preview.current) return `zeigt noch ${preview.sha ? short(preview.sha) : "einen älteren Stand"}, der neue Stand folgt`;
  const days = Math.floor((now / 1000 - preview.updatedAt) / 86_400);
  return days >= STALE_DAYS ? `seit ${days} Tagen unverändert` : "neuester Stand";
}

/**
 * The previews of a ticket as buttons to the running app (ADR 0063): where the work can be seen before it is merged.
 * One app is "Vorschau öffnen"; several name their app. Each lives as long as its pull request is open.
 */
export function PreviewLinks({ previews }: { previews: TaskPreview[] }) {
  const linked = previews.filter((preview) => preview.url);
  if (!linked.length) return null;
  const several = new Set(linked.map((preview) => preview.app)).size > 1 || new Set(linked.map((preview) => preview.pull.number)).size > 1;
  return (
    <ul className="flex flex-col gap-1.5" aria-label="Vorschauen">
      {linked.map((preview) => (
        <li key={`${preview.projectId}:${preview.app}:${preview.pull.number}`} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button asChild variant="secondary" size="sm">
            <a href={preview.url ?? undefined} target="_blank" rel="noreferrer" title={preview.url ?? undefined}>
              {several ? `Vorschau ${preview.app} · #${preview.pull.number}` : "Vorschau öffnen"}
              <ExternalLinkIcon aria-hidden className="size-3.5" />
            </a>
          </Button>
          <span className="text-xs text-muted-foreground">
            {previewNote(preview)} · bis{" "}
            {preview.pull.url ? (
              <a href={preview.pull.url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
                PR #{preview.pull.number}
              </a>
            ) : (
              `PR #${preview.pull.number}`
            )}{" "}
            geschlossen ist
          </span>
        </li>
      ))}
    </ul>
  );
}
