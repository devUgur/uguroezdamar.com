import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CodePage, getCode, parseCodeParams } from "@/src/features/history";

export const metadata: Metadata = { title: "Code" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

export default async function Code({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Params }) {
  const [{ id }, raw] = await Promise.all([params, searchParams]);
  const view = await getCode(id, parseCodeParams({ repo: first(raw.repo), ref: first(raw.ref), path: first(raw.path) }));
  if (!view) notFound();
  return <CodePage view={view} />;
}
