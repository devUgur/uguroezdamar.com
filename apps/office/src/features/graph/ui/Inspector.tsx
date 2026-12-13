import Link from "next/link";
import { cn } from "@ugur/core";
import { Box, listBox, Nothing } from "@/src/ui/parts";
import { EDGE_LABEL, graphHref, NODE_NAME, NODE_TONE } from "../labels";
import type { GraphView, Neighbor } from "../types";
import { GraphMap } from "./GraphMap";
import { stateWord } from "@/src/lib/words";

/** Neighbours grouped by what connects them, in the order they come. */
function groups(neighbors: Neighbor[]): [string, Neighbor[]][] {
  const byRelation = new Map<string, Neighbor[]>();
  for (const neighbor of neighbors) {
    const key = neighbor.via ? "Zwei Schritte entfernt" : EDGE_LABEL[neighbor.edge][neighbor.direction];
    byRelation.set(key, [...(byRelation.get(key) ?? []), neighbor]);
  }
  return [...byRelation.entries()];
}

const isUrl = (value: string | undefined): value is string => Boolean(value && /^https:\/\//.test(value));
/** A document as evidence is worth naming; the name of a table is not. */
const isPath = (value: string | undefined): value is string => Boolean(value && /[/.]/.test(value));

/** The chosen node: what it is, a picture of its neighbourhood and every relation with its evidence. */
export function Inspector({ view }: { view: GraphView }) {
  const { projectId, query, selected } = view;
  if (!selected) return <Nothing>Wähle links einen Knoten, um seine Beziehungen zu sehen.</Nothing>;
  const { node, neighbors } = selected;
  return (
    <section aria-label={`Beziehungen von ${node.label}`} className="flex min-w-0 flex-col gap-3">
      <Box className="flex flex-col gap-1">
        <span className={cn("text-xs font-medium", NODE_TONE[node.type].text)}>{NODE_NAME[node.type]}</span>
        <h2 className="font-serif text-lg break-words">{node.label}</h2>
        {node.status ? <p className="text-xs text-muted-foreground">{stateWord(node.status)}</p> : null}
        <p className="font-mono text-xs break-all text-muted-foreground" title="Kennung im Wissensgraphen">
          {node.id}
        </p>
        <p className="flex gap-3 pt-1 text-xs">
          {([1, 2] as const).map((depth) => (
            <Link
              key={depth}
              href={graphHref(projectId, { ...query, depth })}
              scroll={false}
              aria-current={query.depth === depth ? "true" : undefined}
              className={cn("underline-offset-4 hover:underline", query.depth === depth ? "font-medium" : "text-muted-foreground")}
            >
              {depth === 1 ? "Direkte Nachbarn" : "Zwei Schritte"}
            </Link>
          ))}
        </p>
      </Box>
      {neighbors.length ? <GraphMap projectId={projectId} query={query} center={node} neighbors={neighbors} /> : null}
      {neighbors.length ? (
        groups(neighbors).map(([relation, entries]) => (
          <div key={relation} className="flex flex-col gap-1.5">
            <h3 className="font-sans text-xs font-semibold tracking-normal text-muted-foreground">
              {relation} ({entries.length})
            </h3>
            <ul className={listBox}>
              {entries.map((entry) => (
                <li key={`${entry.edge}-${entry.direction}-${entry.node.id}`} className="flex flex-wrap items-baseline gap-x-2 px-3 py-2 text-sm">
                  <span aria-hidden className={cn("size-2 shrink-0 rounded-full bg-current", NODE_TONE[entry.node.type].text)} />
                  <Link href={graphHref(projectId, { ...query, type: undefined, q: undefined, node: entry.node.id })} scroll={false} className="min-w-0 flex-1 break-words underline-offset-4 hover:underline">
                    {entry.node.label}
                  </Link>
                  {entry.node.status ? <span className="font-mono text-xs text-muted-foreground">{entry.node.status}</span> : null}
                  {isUrl(entry.evidence) ? (
                    <a href={entry.evidence} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground underline-offset-4 hover:underline">
                      Beleg
                    </a>
                  ) : isPath(entry.evidence) ? (
                    <span className="font-mono text-xs text-muted-foreground">{entry.evidence}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ))
      ) : (
        <Nothing>Keine Beziehungen.</Nothing>
      )}
    </section>
  );
}
