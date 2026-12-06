import type { ReactNode } from "react";
import { agentsApiOrigin } from "@/src/adapters/agents-api";
import { SettingsFrame } from "@/src/features/settings";

/** Names the API the office speaks with, so nobody wonders whose data this is. */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return <SettingsFrame stage={(agentsApiOrigin() ?? "ohne API").replace(/^https?:\/\//, "")}>{children}</SettingsFrame>;
}
