import Form from "next/form";
import Link from "next/link";
import { cn } from "@ugur/core";
import { Input } from "@ugur/ui";
import { graphHref, NODE_LABEL, NODE_TONE } from "../labels";
import type { GraphView } from "../types";

/** Search and the node types with their counts; a type filters the list. */
export function TypeNav({ view }: { view: GraphView }) {
  const { projectId, query, summary } = view;
  const types = (summary?.nodeTypes ?? []).filter((type) => summary?.nodes[type]);
  return (
    <nav aria-label="Knotentypen" className="flex min-w-0 flex-col gap-3">
      <Form action={`/settings/projects/${projectId}/graph`} scroll={false} role="search">
        {query.type ? <input type="hidden" name="type" value={query.type} /> : null}
        <Input name="q" defaultValue={query.q} placeholder="Titel, Pfad, ID" aria-label="Im Graphen suchen" className="h-9" />
      </Form>
      <ul className="flex flex-wrap gap-1 lg:flex-col">
        {types.map((type) => {
          const active = query.type === type;
          return (
            <li key={type}>
              <Link
                href={graphHref(projectId, { type: active ? undefined : type, q: query.q, node: query.node, depth: query.depth })}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active && "bg-accent font-medium",
                )}
              >
                <span className="flex items-center gap-2">
                  <span aria-hidden className={cn("size-2 rounded-full bg-current", NODE_TONE[type].text)} />
                  {NODE_LABEL[type]}
                </span>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">{summary?.nodes[type]}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
