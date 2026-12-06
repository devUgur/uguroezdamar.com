import type { Metadata } from "next";
import { getToolServers, ToolsPage } from "@/src/features/tools";

export const metadata: Metadata = { title: "Werkzeuge" };

export default async function Tools() {
  return <ToolsPage {...await getToolServers()} />;
}
