import type { Metadata } from "next";
import { getSkills, SkillsPage } from "@/src/features/skills";

export const metadata: Metadata = { title: "Skills" };

export default async function Skills({ searchParams }: { searchParams: Promise<{ agent?: string | string[] }> }) {
  const { agent } = await searchParams;
  return <SkillsPage {...await getSkills(typeof agent === "string" ? agent : undefined)} />;
}
