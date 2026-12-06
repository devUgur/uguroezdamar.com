import type { ReactNode } from "react";
import { agentsApiOrigin } from "@/src/adapters/agents-api";
import { listProjectsOrNone } from "@/src/features/agents";
import { SettingsFrame } from "@/src/features/settings";

/** Names the API the office speaks with, so nobody wonders whose data this is, and the scope every page reads. */
export default async function SettingsLayout({ children }: { children: ReactNode }) {
  // The projects of the scope bar; the same list the office's own scope menu shows.
  const projects = (await listProjectsOrNone()).map(({ id, name }) => ({ id, name }));
  return (
    <SettingsFrame stage={(agentsApiOrigin() ?? "ohne API").replace(/^https?:\/\//, "")} projects={projects}>
      {children}
    </SettingsFrame>
  );
}
