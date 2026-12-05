import type { Metadata } from "next";
import { RunsPage, usageQuery } from "@/src/features/usage";

export const metadata: Metadata = { title: "Läufe" };

export default async function Runs({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <RunsPage query={await usageQuery(searchParams)} />;
}
