import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getGraph, GraphPage, parseGraphQuery } from "@/src/features/graph";

export const metadata: Metadata = { title: "Wissensgraph" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

export default async function Graph({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Params }) {
  const [{ id }, raw] = await Promise.all([params, searchParams]);
  const query = parseGraphQuery({ type: first(raw.type), q: first(raw.q), node: first(raw.node), depth: first(raw.depth) });
  const view = await getGraph(id, query);
  if (!view) notFound();
  return <GraphPage view={view} />;
}
