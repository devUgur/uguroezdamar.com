import type { Metadata } from "next";
import { getProjects, ProjectsPage } from "@/src/features/projects";

export const metadata: Metadata = { title: "Projekte & GitHub" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

export default async function Projects({ searchParams }: { searchParams: Params }) {
  const [params, data] = await Promise.all([searchParams, getProjects()]);
  return <ProjectsPage data={data} notice={first(params.notice)} error={first(params.error)} />;
}
