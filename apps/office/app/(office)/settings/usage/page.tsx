import type { Metadata } from "next";
import { getUsage, UsagePage } from "@/src/features/usage";

export const metadata: Metadata = { title: "Verbrauch & Limits" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

export default async function Usage({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const query = { from: first(params.from), to: first(params.to), project: first(params.project), agent: first(params.agent), provider: first(params.provider), model: first(params.model) };
  return <UsagePage data={await getUsage(query)} query={query} />;
}
