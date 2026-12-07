import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFactoryRun, RunPage } from "@/src/features/projects";

export const metadata: Metadata = { title: "Lauf der Projektfabrik" };

export default async function FactoryRun({ params }: { params: Promise<{ run: string }> }) {
  const data = await getFactoryRun((await params).run);
  if (!data.run && !data.error) notFound();
  return <RunPage data={data} />;
}
