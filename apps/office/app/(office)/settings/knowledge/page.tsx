import type { Metadata } from "next";
import { getKnowledge, KnowledgePage } from "@/src/features/graph";
import { scopeOf } from "@/src/lib/scope";

export const metadata: Metadata = { title: "Wissen" };

export default async function Knowledge({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <KnowledgePage {...await getKnowledge(scopeOf(await searchParams))} />;
}
