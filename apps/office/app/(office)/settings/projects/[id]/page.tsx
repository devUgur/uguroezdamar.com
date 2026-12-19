import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getProject, getProjectBindings, getProjectInventory, getProjectVariables, ProjectPage, projectTab } from "@/src/features/projects";

export const metadata: Metadata = { title: "Projekt" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

export default async function Project({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Params }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const tab = projectTab(first(query.tab));
  const [data, variables, bindings, inventory] = await Promise.all([
    getProject(id, first(query.q) ?? "", tab),
    tab === "variables" ? getProjectVariables(id, { name: first(query.name), a: first(query.a), b: first(query.b) }) : null,
    tab === "connections" ? getProjectBindings(id) : null,
    tab === "settings" ? getProjectInventory(id) : null,
  ]);
  if (!data.project && !data.error) notFound();
  return <ProjectPage data={data} tab={tab} variables={variables} bindings={bindings} inventory={inventory} />;
}
