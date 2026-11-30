import type { Metadata } from "next";
import { getMachinesPage, MachinesView } from "@/src/features/machines";

export const metadata: Metadata = { title: "Machines" };

type Param = string | string[] | undefined;
const first = (value: Param): string | undefined => (Array.isArray(value) ? value[0] : value);

export default async function MachinesPage({ searchParams }: { searchParams: Promise<{ notice?: Param; error?: Param }> }) {
  const [params, page] = await Promise.all([searchParams, getMachinesPage()]);
  return <MachinesView page={page} notice={first(params.notice)} actionError={first(params.error)} />;
}
