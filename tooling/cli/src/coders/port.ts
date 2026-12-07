import type { CoderLine } from "../commands/coder-stream.ts";
import type { LocalService } from "./local.ts";

/**
 * The seam to one plan of a coding CLI (ADR 0052). Everything that differs between Claude Code, Codex and Copilot is
 * here: the package, how it signs in, the command line and how its output is read. Where it runs (the container, its
 * limits, the checkout, the check) is the same for all and lives in commands/node-implement.ts.
 *
 * An id names a plan, and with it who receives the code: one CLI can serve several (addendum 3). "claude" is Claude
 * Code with the Anthropic plan, "zai" is Claude Code with Z.ai's coding plan, "ollama" and "lmstudio" are Claude Code
 * with a model server on the machine itself. "platform" is Claude Code with the platform's own models, through the
 * API this node is paired with (dauerbetrieb-plan.md, D2). A project chooses an id, never a CLI.
 */
export const CODER_IDS = ["claude", "codex", "copilot", "zai", "ollama", "lmstudio", "platform"] as const;
export type CoderId = (typeof CODER_IDS)[number];

/** How demanding the ticket is (ADR 0043). The adapter maps it to its own models; the platform names none. */
export const CODER_TIERS = ["small", "standard", "large"] as const;
export type CoderTier = (typeof CODER_TIERS)[number];

/** Why a run ended without work: the plan's quota is used up, or the sign-in no longer counts. */
export type CoderFailure = "limit" | "auth";

export interface CoderReader {
  push(chunk: string): CoderLine[];
  end(): CoderLine[];
}

/**
 * How a CLI signs in inside the container. `env`: one long-lived token in a variable. `file`: a login the CLI renews
 * itself, so its file must be writable during the run and is read back afterwards. Never the login of the desktop.
 * `local`: no secret at all. The model runs on this machine; what the node stores is the name of the model the owner
 * chose, and `variable` and `also` are the variables that carry it.
 */
export type CoderCredential =
  | { kind: "env"; variable: string }
  | { kind: "file"; variable: string; directory: string; file: string; login: string[]; refreshed(before: string, after: string): string | null }
  | { kind: "local"; variable: string; also: string[]; service: LocalService }
  /**
   * `job`: nothing to sign in. The job's one-time token is the key and the API this node is paired with the address
   * (node-implement.ts, jobSession); it dies with the job.
   */
  | { kind: "job" };

/** How a CLI is signed in: with the owner's plan, or with an API key that is billed per token (ADR 0057). */
export type CoderMode = "subscription" | "api";

/** Which account stands behind a sign-in: the owner's own name for it, kept next to the sign-in, never a credential. */
export interface CoderAccount {
  mode: CoderMode;
  label: string;
}

export const DEFAULT_ACCOUNT_LABEL = "Abo";

/** A name as the owner typed it, cut to what the platform shows; empty becomes the default. */
export function accountLabel(text: string | null | undefined): string {
  return (text ?? "").replace(/[^\p{L}\p{N} ._@+-]/gu, "").trim().slice(0, 40) || DEFAULT_ACCOUNT_LABEL;
}

export interface CoderAdapter {
  id: CoderId;
  label: string;
  /** The program this plan runs with. Plans of one CLI share its image. */
  cli: "claude" | "codex" | "copilot";
  /** The npm package and the exact version in the image. */
  package: string;
  version: string;
  credential: CoderCredential;
  /** Fixed, non-secret variables of the container. */
  env: Record<string, string>;
  /** The hosts the CLI needs for its model and its sign-in, by exact name. Besides the registries, all its container reaches. */
  hosts: string[];
  /** How to get the credential, as the CLI tells the owner. */
  instructions: string;
  /** What the owner should know before he signs this plan in: what its provider allows. Absent: nothing to add. */
  caution?: string;
  /** How a token of this plan begins; only used to say whether a copied text contains one at all. */
  tokenStart?: RegExp;
  /**
   * For a token the CLI makes itself: the command that makes it, with the program on this machine or, without it,
   * the same version through npx. Absent: the owner makes the token elsewhere, as the instructions say.
   */
  token?: (installed: boolean) => string[];
  /** The credential in a pasted or written text; null when there is none or it is cut. */
  extract(text: string): string | null;
  /**
   * A second way to sign in, outside of a plan: an API key in a variable of its own. The CLI then bills per token, so
   * the owner chooses it explicitly (`login <cli> --api-key`) and the platform books its cost.
   */
  apiKey?: { variable: string; instructions: string; extract(text: string): string | null };
  /** Whether a job may name this model; the platform owns the list, the adapter only the shape it passes on. */
  accepts(model: string): boolean;
  /** The command line for a tier, or for the model the owner chose for it. */
  command(tier: CoderTier, model?: string): string[];
  reader(): CoderReader;
  /** Prints the sign-in's account without a model call (`claude auth status`); `node coder test --record` shows its shape. */
  status?: string[];
  /** What kind of failure the CLI's own words describe; undefined for an ordinary failed run. */
  failure(output: string): CoderFailure | undefined;
}

/** A stored or pasted sign-in with its kind: the plan's first, then an API key; null when the text holds neither. */
export function credentialOf(adapter: CoderAdapter, text: string): { value: string; mode: CoderMode } | null {
  const plan = adapter.extract(text);
  if (plan) return { value: plan, mode: "subscription" };
  const key = adapter.apiKey?.extract(text);
  return key ? { value: key, mode: "api" } : null;
}

const LIMIT = /usage limit|rate limit|limit reached|hit your .{0,20}limit|quota exceeded|too many requests|\b429\b/i;
const AUTH = /invalid (api key|bearer token|authentication)|authentication[_ ](error|failed)|not logged in|please run \/login|login expired|oauth token .{0,30}(expired|revoked)|refresh token|unauthorized|\b401\b/i;

/** The words all three use for a used-up plan or a dead sign-in. Only asked after a run that failed. */
export function commonFailure(output: string): CoderFailure | undefined {
  const tail = output.slice(-2_000);
  if (LIMIT.test(tail)) return "limit";
  if (AUTH.test(tail)) return "auth";
  return undefined;
}
