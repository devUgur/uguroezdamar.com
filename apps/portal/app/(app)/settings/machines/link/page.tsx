import type { Metadata } from "next";
import { getLinkPage, LinkRequestView } from "@/src/features/machines";

export const metadata: Metadata = { title: "Connect a machine" };

type Param = string | string[] | undefined;
const first = (value: Param): string | undefined => (Array.isArray(value) ? value[0] : value);

export default async function MachineLinkPage({ searchParams }: { searchParams: Promise<{ code?: Param; notice?: Param; error?: Param }> }) {
  const params = await searchParams;
  const page = await getLinkPage(first(params.code));
  return <LinkRequestView page={page} notice={first(params.notice)} actionError={first(params.error)} />;
}
