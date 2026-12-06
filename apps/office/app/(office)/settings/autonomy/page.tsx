import type { Metadata } from "next";
import { AutonomyPage, getAutonomy } from "@/src/features/autonomy";

export const metadata: Metadata = { title: "Berechtigungen" };

export default async function Autonomy() {
  return <AutonomyPage {...await getAutonomy()} />;
}
