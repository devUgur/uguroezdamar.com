import type { Metadata } from "next";
import { ConnectionsPage, getConnections } from "@/src/features/projects";

export const metadata: Metadata = { title: "Verbindungen" };

export default async function Connections() {
  return <ConnectionsPage data={await getConnections()} />;
}
