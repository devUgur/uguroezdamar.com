import type { Requirement, Seat, Stage } from "./types";

/**
 * The words and commands of connecting a machine, in one place: the page, the steps and the checklist read them here,
 * so a changed command is changed once. Commands are shown to be copied; nothing here runs anything.
 */
export const REPOSITORY_URL = "https://github.com/devUgur/uguroezdamar.com.git";

export const nodeIdOf = (seat: Seat): string => seat.id.replace(/^node:/, "");

export const commands = {
  clone: `git clone ${REPOSITORY_URL}`,
  install: "cd uguroezdamar.com; pnpm install",
  join: (code: string, stage: Stage) => `pnpm ugur node join ${code} --stage ${stage}`,
  start: (stage: Stage) => `pnpm ugur node start --stage ${stage}`,
  claudeToken: "claude setup-token",
  storeToken: (nodeId: string) => `pnpm ugur node coder-token ${nodeId}`,
} as const;

export interface SetupStep {
  title: string;
  text: string;
  commands: string[];
}

/** The steps for a new machine, with the one-time code filled in. */
export function setupSteps(code: string, stage: Stage): SetupStep[] {
  return [
    {
      title: "Get the agent",
      text: "Only the first time on this machine. It needs Git, Node 24, pnpm and Docker Desktop running.",
      commands: [commands.clone, commands.install],
    },
    {
      title: "Connect the machine",
      text: "Run this in the folder from step 1. It asks you to choose a passphrase that protects the machine's key, then stays connected until you press Ctrl+C.",
      commands: [commands.join(code, stage)],
    },
    {
      title: "Check that it arrived",
      text: "The machine appears in the list on this page as a new workplace. Reload the list to see it.",
      commands: [],
    },
  ];
}

/** What a machine needs before it takes tickets, each with the command that fixes it. */
export function requirements(seat: Seat, stage: Stage): Requirement[] {
  const nodeId = nodeIdOf(seat);
  return [
    { label: "Connected", met: seat.status === "online", hint: "Start the agent on that machine.", command: commands.start(stage) },
    { label: "Docker running", met: seat.capabilities?.containers === true, hint: "Start Docker Desktop on that machine, then restart the agent.", command: commands.start(stage) },
    {
      label: "Claude Code signed in",
      met: seat.capabilities?.coders.includes("claude") === true,
      hint: "Create a token with your Claude subscription and store it for this machine, then restart the agent.",
      command: `${commands.claudeToken}; ${commands.storeToken(nodeId)}`,
    },
  ];
}

export function memory(bytes: number | null | undefined): string | null {
  return bytes ? `${Math.round(bytes / 1024 ** 3)} GB` : null;
}

export function ago(seconds: number | null, now = Date.now() / 1000): string {
  if (!seconds) return "never";
  const delta = Math.max(0, Math.round(now - seconds));
  if (delta < 90) return "just now";
  if (delta < 3600) return `${Math.round(delta / 60)} min ago`;
  if (delta < 86_400) return `${Math.round(delta / 3600)} h ago`;
  return `${Math.round(delta / 86_400)} d ago`;
}
