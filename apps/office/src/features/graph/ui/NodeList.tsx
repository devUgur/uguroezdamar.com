import Link from "next/link";
import { cn } from "@ugur/core";
import { listBox, Nothing } from "@/src/ui/parts";
import { graphHref, NODE_LABEL, NODE_TONE } from "../labels";
import type { GraphView } from "../types";
import { stateWord } from "@/src/lib/words";

/** The nodes of the current filter; one click puts a node into the inspector. */
export function NodeList({ view }: { view: GraphView }) {
  const { projectId, query, nodes } = view;
  const heading = query.q ? `Treffer für „${query.q}“` : NODE_LABEL[query.type ?? "task"];
  return (
    <section aria-label={heading} className="flex min-w-0 flex-col gap-2">
      <h2 className="font-sans text-sm font-semibold tracking-normal">
        {heading} <span className="font-normal text-muted-foreground">({nodes.length})</span>
      </h2>
      {nodes.length ? (
        <ul className={cn(listBox, "max-h-[70vh] overflow-y-auto")}>
          {nodes.map((node) => {
            const active = query.node === node.id;
            return (
              <li key={node.id}>
                <Link
                  href={graphHref(projectId, { ...query, node: node.id })}
                  aria-current={active ? "true" : undefined}
                  scroll={false}
                  className={cn("flex items-baseline gap-2 px-3 py-2 text-sm transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none", active && "bg-accent")}
                >
                  <span aria-hidden className={cn("size-2 shrink-0 translate-y-[-1px] rounded-full bg-current", NODE_TONE[node.type].text)} />
                  <span className="min-w-0 flex-1 break-words">{node.label}</span>
                  {node.status ? <span className="shrink-0 text-xs text-muted-foreground">{stateWord(node.status)}</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <Nothing>{query.q ? "Nichts gefunden." : "Noch nichts von dieser Art im Graphen."}</Nothing>
      )}
    </section>
  );
}
