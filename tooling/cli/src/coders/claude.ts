import { CoderStream } from "../commands/coder-stream.ts";
import { commonFailure, type CoderAdapter, type CoderTier } from "./port.ts";

/**
 * Aliases, not versions: the CLI resolves them to the newest model of that family the plan offers (Sonnet 5.5 for
 * "sonnet" in December 2026). Which tier a ticket gets is the platform's decision (apps/api nodes/port.ts, coderTier):
 * "standard" unless the ticket is small or critical, one higher after QA sent it back.
 */
export const CLAUDE_MODELS: Record<CoderTier, string> = { small: "haiku", standard: "sonnet", large: "opus" };
const MODELS = CLAUDE_MODELS;
/** An alias, or one exact Claude model: what `--model` takes. */
const MODEL = /^(haiku|sonnet|opus|claude-[a-z0-9][a-z0-9.-]{2,50})$/;
export const CLAUDE_PACKAGE = "@anthropic-ai/claude-code";
export const CLAUDE_VERSION = "2.1.332";
const PACKAGE = CLAUDE_PACKAGE;
const VERSION = CLAUDE_VERSION;
/** For every plan of Claude Code: no update inside a run, and no traffic to Anthropic that is not the model call. */
export const CLAUDE_ENV = { DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" };

/**
 * One headless run. With a model: an alias or a full name. Without: the model comes from the plan's variables.
 * stream-json: every step arrives as one line while the CLI works, so the office can show it live (ADR 0049).
 */
export const claudeCommand = (model?: string): string[] => [
  "claude", "-p", ...(model ? ["--model", model] : []), "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--dangerously-skip-permissions", "--max-turns", "80", "--no-session-persistence",
];

/**
 * The Claude token in a copied text: the line that starts it plus the following lines that are only token characters
 * (a terminal's wrap), joined. Null without a complete token.
 */
export function extractClaudeToken(text: string): string | null {
  // A terminal selection may carry a frame or invisible marks; any other punctuation is prose and ends the token.
  const lines = text.replace(/[\r​-‏⁠﻿─-╿|]/g, "").split("\n").map((line) => line.trim());
  const start = lines.findIndex((line) => /sk-ant-oat\d{2}-/.test(line));
  if (start < 0) return null;
  const first = lines[start]!;
  let token = first.slice(first.search(/sk-ant-oat\d{2}-/)).match(/^[A-Za-z0-9_-]+/)?.[0] ?? "";
  for (const part of lines.slice(start + 1)) {
    if (!/^[A-Za-z0-9_-]+$/.test(part)) break;
    token += part;
  }
  // A paste may have turned the wraps into spaces. Only when nothing but the token was copied: words after a cut token
  // would otherwise complete it.
  const pieces = lines.join(" ").trim().split(/\s+/);
  if (pieces.length <= 3 && pieces[0]!.startsWith("sk-ant-oat") && pieces.every((piece) => /^[A-Za-z0-9_-]+$/.test(piece))) token = pieces.join("");
  return /^sk-ant-oat\d{2}-[A-Za-z0-9_-]{80,}$/.test(token) ? token : null;
}

/** An Anthropic API key in a pasted text; null without a whole one. */
export function extractAnthropicKey(text: string): string | null {
  return text.match(/sk-ant-api\d{2}-[A-Za-z0-9_-]{80,}/)?.[0] ?? null;
}

/**
 * Claude Code with the owner's plan. The token comes from `claude setup-token`: made for scripts, valid for a year,
 * separate from the desktop login. ANTHROPIC_API_KEY would outrank it, so a container gets exactly one of the two: the
 * plan's token, or, when the owner signed this node in with an API key instead, that key. Not `--bare`: that mode
 * ignores the plan's token.
 */
export const claude: CoderAdapter = {
  id: "claude",
  label: "Claude Code",
  cli: "claude",
  package: PACKAGE,
  version: VERSION,
  credential: { kind: "env", variable: "CLAUDE_CODE_OAUTH_TOKEN" },
  env: CLAUDE_ENV,
  hosts: ["api.anthropic.com"],
  tokenStart: /sk-ant-oat\d{2}-/,
  instructions: "Führe `claude setup-token` aus und kopiere den ganzen Token (bei Umbruch alle Zeilen, Text drumherum stört nicht).",
  token: (installed) => (installed ? ["claude", "setup-token"] : ["npx", "-y", `${PACKAGE}@${VERSION}`, "setup-token"]),
  extract: extractClaudeToken,
  apiKey: {
    variable: "ANTHROPIC_API_KEY",
    instructions: "Erstelle unter https://console.anthropic.com/settings/keys einen Schlüssel nur für diesen Rechner und kopiere ihn.",
    extract: extractAnthropicKey,
  },
  accepts: (model) => MODEL.test(model),
  command: (tier, model) => claudeCommand(model && MODEL.test(model) ? model : MODELS[tier]),
  reader: () => new CoderStream(),
  status: ["claude", "auth", "status"],
  failure: commonFailure,
};
