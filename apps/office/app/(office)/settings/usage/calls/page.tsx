import type { Metadata } from "next";
import { CallsPage, usageQuery } from "@/src/features/usage";

export const metadata: Metadata = { title: "Aufrufe" };

export default async function Calls({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <CallsPage query={await usageQuery(searchParams)} />;
}
