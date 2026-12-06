import type { Metadata } from "next";
import { getVariableGroups, VariableGroupsPage } from "@/src/features/projects";

export const metadata: Metadata = { title: "Variablen-Gruppen" };

type Query = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

export default async function Variables({ searchParams }: { searchParams: Query }) {
  const query = await searchParams;
  return <VariableGroupsPage data={await getVariableGroups({ group: first(query.group), name: first(query.name) })} />;
}
