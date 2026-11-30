import type { Metadata } from "next";
import { getOverview, OverviewPage } from "@/src/features/settings";

export const metadata: Metadata = { title: "Einstellungen" };

export default async function Settings() {
  return <OverviewPage overview={await getOverview()} />;
}
