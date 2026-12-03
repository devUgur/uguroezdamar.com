import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getProject, ProjectPage, projectTab } from "@/src/features/projects";

export const metadata: Metadata = { title: "Projekt" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

export default async function Project({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Params }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const tab = projectTab(first(query.tab));
  const data = await getProject(id, first(query.q) ?? "", tab);
  if (!data.project && !data.error) notFound();
  return <ProjectPage data={data} tab={tab} />;
}
