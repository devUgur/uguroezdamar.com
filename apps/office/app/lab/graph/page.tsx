import { notFound } from "next/navigation";
import { GraphPage } from "@/src/features/graph";
import { SAMPLE_GRAPH } from "@/src/features/graph/sample";

export const metadata = { title: "Graph-Labor" };

/** The knowledge graph page with sample data, without API and sign-in, to look at it while building it. Only locally. */
export default function GraphLabPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="min-h-dvh bg-background p-4 sm:p-8">
      <GraphPage view={SAMPLE_GRAPH} />
    </main>
  );
}
