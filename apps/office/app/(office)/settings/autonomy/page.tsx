import type { Metadata } from "next";
import { AutonomyPage, getAutonomy } from "@/src/features/autonomy";

export const metadata: Metadata = { title: "Autonomie" };

export default async function Autonomy() {
  return <AutonomyPage {...await getAutonomy()} />;
}
