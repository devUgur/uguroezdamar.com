import Link from "next/link";
import { cn } from "@ugur/core";
import { projectFile } from "@/src/lib/scope";
import { EnvironmentDot } from "@/src/ui/environment";
import type { EnvironmentOverview } from "../../types";

const chip = "relative z-10 inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-background/60 px-2 py-0.5 text-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Prod, Dev and the open previews of a project, each a way to the running app (ADR 0063, E2). Above the card's own
 * button, so a click opens the app and does not choose the project.
 */
export function EnvironmentChips({ projectId, overview }: { projectId: string; overview: EnvironmentOverview | undefined }) {
  if (!overview) return null;
  const stages = [
    { label: "Prod", stage: "Produktion", cell: overview.production },
    { label: "Dev", stage: "Dev", cell: overview.dev },
  ].filter((entry) => entry.cell?.url);
  if (!stages.length && !overview.previews) return null;
  const app = overview.apps > 1 ? `${overview.app} · ` : "";
  return (
    <nav aria-label="Umgebungen" className="flex flex-wrap items-center gap-1.5">
      {stages.map(({ label, stage, cell }) => (
        <a key={label} href={cell?.url ?? undefined} target="_blank" rel="noreferrer" title={`${app}${stage}: ${cell?.url}`} className={chip}>
          <EnvironmentDot state={cell?.state} />
          {label}
        </a>
      ))}
      {overview.previews ? (
        <Link href={`${projectFile(projectId, "apps")}#umgebungen`} prefetch={false} className={cn(chip, "text-muted-foreground")}>
          {overview.previews === 1 ? "1 Vorschau" : `${overview.previews} Vorschauen`}
        </Link>
      ) : null}
    </nav>
  );
}
