import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ComparePage, getComparison } from "@/src/features/history";

export const metadata: Metadata = { title: "Vergleich" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

export default async function Compare({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Params }) {
  const [{ id }, raw] = await Promise.all([params, searchParams]);
  const view = await getComparison(id, { repo: first(raw.repo), base: first(raw.base), head: first(raw.head) });
  if (!view) notFound();
  return <ComparePage view={view} />;
}
