import type { Metadata } from "next";
import { OverviewPage, usageQuery } from "@/src/features/usage";

export const metadata: Metadata = { title: "Verbrauch & Limits" };

export default async function Overview({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <OverviewPage query={await usageQuery(searchParams)} />;
}
