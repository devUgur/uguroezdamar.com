import type { Metadata } from "next";
import { getLink, LinkPage } from "@/src/features/machines";

export const metadata: Metadata = { title: "Rechner verbinden" };

type Params = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

/** Where `pnpm ugur node join` opens the browser; the same path as in the portal. */
export default async function Link({ searchParams }: { searchParams: Params }) {
  return <LinkPage data={await getLink(first((await searchParams).code) ?? "")} />;
}
