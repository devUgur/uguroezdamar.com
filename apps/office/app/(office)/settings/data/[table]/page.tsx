import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTable, TablePage } from "@/src/features/data";

export const metadata: Metadata = { title: "Datenbank" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

export default async function DataTable({ params, searchParams }: { params: Promise<{ table: string }>; searchParams: Params }) {
  const [{ table }, query] = await Promise.all([params, searchParams]);
  const { data, error } = await getTable(table, Number(first(query.offset)) || 0);
  if (!data && !error) notFound();
  return <TablePage data={data} error={error} />;
}
