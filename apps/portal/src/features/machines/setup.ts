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
  // One command on the machine for the first time and every time after (tooling/cli, node-up.ts).
  join: (stage: Stage, portal: string) => `pnpm ugur node up --stage ${stage} --portal ${portal}`,
  start: (stage: Stage) => `pnpm ugur node up --stage ${stage}`,
  login: (coder: string, nodeId: string, stage: Stage) => `pnpm ugur node coder login ${coder} ${nodeId} --stage ${stage}`,
} as const;

export interface SetupStep {
  title: string;
  text: string;
  commands: string[];
}

/** The steps for a new machine. Nothing is copied but the commands: the approval happens in the browser. */
export function setupSteps(stage: Stage, portal: string): SetupStep[] {
  return [
    {
      title: "Get the agent",
      text: "Only the first time on that machine. It needs Git, Node 24, pnpm and Docker Desktop running.",
      commands: [commands.clone, commands.install],
    },
    {
      title: "Start the connection",
      text: "Run this in the folder from step 1. It asks you to choose a passphrase that protects the machine's key, then opens this portal in the browser.",
      commands: [commands.join(stage, portal)],
    },
    {
      title: "Approve in the browser",
      text: "Check that the code in the browser is the one in the terminal, then approve. The machine connects by itself and appears here as a new workplace.",
      commands: [],
    },
  ];
}

/** The code a machine shows, as the API accepts it. Checked before anything is asked of the API. */
export const USER_CODE = /^[BCDFGHJKLMNPQRSTVWXZ2-9]{4}-[BCDFGHJKLMNPQRSTVWXZ2-9]{4}$/;

/** The coding CLIs a machine can work with, each with the plan it uses (apps/api/src/nodes/port.ts). */
export const CODERS = [
  { id: "claude", label: "Claude Code", plan: "Claude Pro, Max or Ultra" },
  { id: "codex", label: "Codex", plan: "ChatGPT Plus or Pro" },
  { id: "copilot", label: "GitHub Copilot", plan: "Copilot" },
  { id: "zai", label: "Z.ai GLM", plan: "GLM Coding Plan, through Claude Code; open data policy only" },
  { id: "ollama", label: "Ollama (local)", plan: "no plan: a model on the machine, through Claude Code" },
  { id: "lmstudio", label: "LM Studio (local)", plan: "no plan: a model on the machine, through Claude Code" },
  { id: "platform", label: "Plattform-Modelle", plan: "no plan: the platform's models, through Claude Code; no sign-in" },
] as const;

export interface CoderState {
  id: string;
  label: string;
  plan: string;
  signedIn: boolean;
  /** The CLI is installed on the machine itself: a sign that the owner has the plan, nothing more. */
  found: boolean;
  command: string;
}

/** Every CLI of one machine: signed in for the node, or the command that does it. */
export function coderStates(seat: Seat, stage: Stage): CoderState[] {
  return CODERS.map((coder) => ({
    ...coder,
    signedIn: seat.capabilities?.coders.includes(coder.id) === true,
    found: seat.capabilities?.clis?.some((cli) => cli.id === coder.id) === true,
    command: commands.login(coder.id, nodeIdOf(seat), stage),
  }));
}

/** What a machine needs before it takes tickets, each with the command that fixes it. */
export function requirements(seat: Seat, stage: Stage): Requirement[] {
  const nodeId = nodeIdOf(seat);
  return [
    { label: "Connected", met: seat.status === "online", hint: "Start the agent on that machine.", command: commands.start(stage) },
    { label: "Docker running", met: seat.capabilities?.containers === true, hint: "Start Docker Desktop on that machine, then restart the agent.", command: commands.start(stage) },
    {
      label: "A coding CLI signed in",
      met: (seat.capabilities?.coders.length ?? 0) > 0,
      hint: "Sign in with one of your plans below. Claude Code is the default.",
      command: commands.login("claude", nodeId, stage),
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
