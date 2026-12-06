import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getHistory, HistoryPage, parseHistoryFilter } from "@/src/features/history";

export const metadata: Metadata = { title: "Verlauf" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

export default async function History({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Params }) {
  const [{ id }, raw] = await Promise.all([params, searchParams]);
  const filter = parseHistoryFilter({ q: first(raw.q), ticket: first(raw.ticket), author: first(raw.author), unlinked: first(raw.unlinked) });
  const view = await getHistory(id, filter, first(raw.sha));
  if (!view) notFound();
  return <HistoryPage view={view} />;
}
