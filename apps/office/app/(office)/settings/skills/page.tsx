import type { Metadata } from "next";
import { getSkills, SkillsPage } from "@/src/features/skills";
import { scopeOf } from "@/src/lib/scope";

export const metadata: Metadata = { title: "Skills" };

export default async function Skills({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  return <SkillsPage {...await getSkills(typeof query.agent === "string" ? query.agent : undefined, scopeOf(query))} />;
}
