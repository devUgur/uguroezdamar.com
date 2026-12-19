import type { Metadata } from "next";
import { ActivityPage, getActivity } from "@/src/features/activity";
import { scopeOf } from "@/src/lib/scope";

export const metadata: Metadata = { title: "Aktivität" };

export default async function Activity({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <ActivityPage activity={await getActivity(scopeOf(await searchParams))} />;
}
