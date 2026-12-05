import type { Metadata } from "next";
import { getKnowledge, KnowledgePage } from "@/src/features/graph";

export const metadata: Metadata = { title: "Wissen" };

export default async function Knowledge() {
  return <KnowledgePage {...await getKnowledge()} />;
}
