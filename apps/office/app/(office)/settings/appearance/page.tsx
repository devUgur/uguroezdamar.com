import type { Metadata } from "next";
import { portalUrl, requireSession } from "@/src/adapters/session";
import { AppearancePage } from "@/src/features/agents";

export const metadata: Metadata = { title: "Darstellung & Konto" };

export default async function Appearance() {
  const session = await requireSession("/settings/appearance");
  return <AppearancePage email={session.email} owner={session.canManage} portalUrl={portalUrl()} />;
}
