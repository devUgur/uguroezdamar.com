import { ActivityIcon, BellRingIcon, LayersIcon, OctagonAlertIcon, type LucideIcon } from "lucide-react";

/** The quick choices of the board and of the projects, each with its sign and, once something matches, its color. */
export const QUICK_LOOK: Record<"all" | "running" | "owner" | "blocked", { icon: LucideIcon; tone: string }> = {
  all: { icon: LayersIcon, tone: "" },
  running: { icon: ActivityIcon, tone: "text-room-qa" },
  owner: { icon: BellRingIcon, tone: "text-destructive" },
  blocked: { icon: OctagonAlertIcon, tone: "text-room-command" },
};
