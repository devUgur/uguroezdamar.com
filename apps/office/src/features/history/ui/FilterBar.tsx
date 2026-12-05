import Link from "next/link";
import { SearchIcon } from "lucide-react";
import { Button, Input } from "@ugur/ui";
import type { HistoryFilter } from "../types";

/** The filters as a plain GET form: every filtered view is a link (plan 7.1). */
export function FilterBar({ projectId, filter }: { projectId: string; filter: HistoryFilter }) {
  const active = Boolean(filter.q || filter.ticket || filter.author || filter.unlinked);
  return (
    <form method="get" role="search" aria-label="Commits filtern" className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-48 flex-1">
        <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input id="history-search" type="search" name="q" defaultValue={filter.q} placeholder="Betreff oder SHA" aria-label="Betreff oder SHA" className="h-8 pl-8" />
      </div>
      <Input name="ticket" defaultValue={filter.ticket} placeholder="Ticket, z. B. UGR-42" aria-label="Ticket" className="h-8 w-40 font-mono" />
      <Input name="author" defaultValue={filter.author} placeholder="Autor (Login)" aria-label="Autor" className="h-8 w-36" />
      <label className="flex h-8 items-center gap-2 text-sm">
        <input type="checkbox" name="unlinked" value="1" defaultChecked={filter.unlinked} className="size-4 accent-foreground" />
        nur ohne Ticket
      </label>
      <Button type="submit" size="sm" variant="outline">
        Filtern
      </Button>
      {active ? (
        <Button asChild size="sm" variant="ghost">
          <Link href={`/settings/projects/${projectId}/history`}>Zurücksetzen</Link>
        </Button>
      ) : null}
    </form>
  );
}
