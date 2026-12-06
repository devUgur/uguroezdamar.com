import type { Metadata } from "next";
import { AutonomyPage, getAutonomy } from "@/src/features/autonomy";
import { scopeOf } from "@/src/lib/scope";

export const metadata: Metadata = { title: "Berechtigungen" };

export default async function Autonomy({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <AutonomyPage {...await getAutonomy(scopeOf(await searchParams))} />;
}
