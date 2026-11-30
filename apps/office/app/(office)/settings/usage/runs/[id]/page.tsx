import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getRun, RunPage } from "@/src/features/usage";

export const metadata: Metadata = { title: "Lauf" };

export default async function Run({ params }: { params: Promise<{ id: string }> }) {
  const { trace, error } = await getRun((await params).id);
  if (!trace && !error) notFound();
  return <RunPage trace={trace} error={error} />;
}
