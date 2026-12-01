import type { Metadata } from "next";
import { ActivityPage, getActivity } from "@/src/features/activity";

export const metadata: Metadata = { title: "Aktivität" };

export default async function Activity() {
  return <ActivityPage activity={await getActivity()} />;
}
