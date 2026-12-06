import type { Metadata } from "next";
import { LimitsPage } from "@/src/features/usage";
import { scopeOf } from "@/src/lib/scope";

export const metadata: Metadata = { title: "Limits" };

export default async function Limits({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <LimitsPage project={scopeOf(await searchParams)} />;
}
