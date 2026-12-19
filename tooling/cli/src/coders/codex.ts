import { CODER_PREVIEW_CHARS, CODER_TEXT_CHARS, type CoderItem, type CoderLine, count, cut, stringify } from "../commands/coder-stream.ts";
import { redactOutput } from "../commands/node-job.ts";
import { commonFailure, type CoderAdapter, type CoderReader, type CoderTier } from "./port.ts";

/** The plan decides which models exist, so the tier only sets how long Codex thinks; the model stays its default. */
const EFFORT: Record<CoderTier, string> = { small: "low", standard: "medium", large: "high" };
/** What a job may name instead of the tier's own: how hard Codex thinks on its standard model. */
const EFFORTS = Object.values(EFFORT);
const MAX_LINE = 4_000_000;

interface Auth {
  auth_mode: string | null;
  tokens: { id_token: string; access_token: string; refresh_token: string; account_id: string | null };
  last_refresh: string | null;
}

const text = (value: unknown, max = 16_384): value is string => typeof value === "string" && value.length > 0 && value.length <= max;

/** A ChatGPT login as `codex login` writes it; only the known fields, null when it is something else. */
function auth(raw: string): Auth | null {
  try {
    const value = JSON.parse(raw) as { auth_mode?: unknown; last_refresh?: unknown; tokens?: Record<string, unknown> } | null;
    const tokens = value?.tokens;
    if (!value || !tokens || !text(tokens.id_token) || !text(tokens.access_token) || !text(tokens.refresh_token)) return null;
    return {
      auth_mode: text(value.auth_mode, 40) ? value.auth_mode : null,
      tokens: { id_token: tokens.id_token, access_token: tokens.access_token, refresh_token: tokens.refresh_token, account_id: text(tokens.account_id, 200) ? tokens.account_id : null },
      last_refresh: text(value.last_refresh, 60) ? value.last_refresh : null,
    };
  } catch {
    return null;
  }
}

/** Without an API key, even when the file had one: a run through the plan must never be billed to the API. */
const write = (value: Auth): string =>
  JSON.stringify({ ...(value.auth_mode ? { auth_mode: value.auth_mode } : {}), OPENAI_API_KEY: null, tokens: value.tokens, ...(value.last_refresh ? { last_refresh: value.last_refresh } : {}) });

/**
 * The login after a run, when Codex renewed it. The container could write anything into its file, so only a login of
 * the same account is taken, and only its known fields. Null when nothing is to be kept.
 */
export function refreshedAuth(before: string, after: string): string | null {
  const old = auth(before);
  const renewed = auth(after);
  if (!old || !renewed) return null;
  if (old.tokens.account_id !== renewed.tokens.account_id || old.auth_mode !== renewed.auth_mode) return null;
  const next = write(renewed);
  return next === write(old) ? null : next;
}

/**
 * Reads `codex exec --json`. One run is one turn: its items are messages, reasoning, commands, file changes and tool
 * calls; the tokens come once at the end. `error` lines are retries ("Reconnecting… 2/5"), only `turn.failed` ends it.
 */
export class CodexStream implements CoderReader {
  private buffer = "";
  private last = "";
  private readonly started = Date.now();
  private readonly open = new Set<string>();

  push(chunk: string): CoderLine[] {
    this.buffer += chunk;
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";
    if (this.buffer.length > MAX_LINE) this.buffer = "";
    return lines.map((line) => this.line(line)).filter((line) => line.items.length || line.result);
  }

  end(): CoderLine[] {
    const rest = this.buffer;
    this.buffer = "";
    return rest.trim() ? [this.line(rest)].filter((line) => line.items.length || line.result) : [];
  }

  private line(raw: string): CoderLine {
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(raw.trim()) as Record<string, unknown>;
    } catch {
      return { items: [] };
    }
    if (!event || typeof event !== "object") return { items: [] };
    const durationMs = Date.now() - this.started;
    if (event.type === "item.started" || event.type === "item.completed") return { items: this.item(event.item, event.type === "item.completed") };
    if (event.type === "turn.completed") {
      const usage = (event.usage ?? {}) as Record<string, unknown>;
      const tokensIn = count(usage.input_tokens);
      const tokensOut = count(usage.output_tokens);
      return {
        items: [
          { kind: "usage", step: 1, tokensIn, tokensOut, cacheReadTokens: count(usage.cached_input_tokens) },
          { kind: "result", step: 1, ok: true, turns: 1, durationMs, tokensIn, tokensOut, notionalUsd: 0 },
        ],
        result: { text: this.last, ok: true },
      };
    }
    if (event.type === "turn.failed") {
      const message = stringify((event.error as { message?: unknown } | undefined)?.message) || "Codex hat den Lauf abgebrochen.";
      return {
        items: [{ kind: "result", step: 1, ok: false, turns: 1, durationMs, tokensIn: 0, tokensOut: 0, notionalUsd: 0 }],
        result: { text: redactOutput(message), ok: false },
      };
    }
    return { items: [] };
  }

  private item(value: unknown, done: boolean): CoderItem[] {
    if (!value || typeof value !== "object") return [];
    const item = value as Record<string, unknown>;
    const id = stringify(item.id).slice(0, 80);
    if (item.type === "agent_message" || item.type === "reasoning") {
      const said = stringify(item.text);
      if (!done || !said.trim()) return [];
      if (item.type === "agent_message") this.last = said;
      return [{ kind: item.type === "reasoning" ? "thinking" : "text", step: 1, text: cut(said, CODER_TEXT_CHARS) }];
    }
    const call = toolOf(item);
    if (!call) return [];
    const items: CoderItem[] = [];
    if (!this.open.has(id)) {
      this.open.add(id);
      items.push({ kind: "tool_call", step: 1, callId: id, tool: call.tool, args: cut(call.args, CODER_PREVIEW_CHARS) });
    }
    if (done) {
      this.open.delete(id);
      items.push({ kind: "tool_result", step: 1, callId: id, ok: item.status !== "failed" && item.status !== "declined", preview: cut(call.output, CODER_PREVIEW_CHARS) });
    }
    return items;
  }
}

function toolOf(item: Record<string, unknown>): { tool: string; args: string; output: string } | null {
  switch (item.type) {
    case "command_execution":
      return { tool: "Bash", args: stringify(item.command), output: stringify(item.aggregated_output) };
    case "file_change":
      return { tool: "Edit", args: JSON.stringify(item.changes ?? []), output: "" };
    case "mcp_tool_call":
      return { tool: `${stringify(item.server)}.${stringify(item.tool)}`.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 80), args: stringify(item.arguments), output: stringify(item.error ?? item.result) };
    case "web_search":
      return { tool: "WebSearch", args: stringify(item.query), output: "" };
    default:
      return null;
  }
}

/**
 * Codex with the owner's ChatGPT plan. Its login renews itself, and each renewal replaces the stored one. So the node
 * signs in on its own (device code, in the container) and keeps that login to itself: two users of one login file
 * would drift apart and sign each other out. One job at a time per node keeps the renewals in one line.
 */
export const codex: CoderAdapter = {
  id: "codex",
  label: "Codex",
  cli: "codex",
  package: "@openai/codex",
  version: "0.172.0",
  credential: {
    kind: "file",
    variable: "CODEX_HOME",
    directory: "/home/node/.codex",
    file: "auth.json",
    login: ["codex", "login", "--device-auth", "-c", 'cli_auth_credentials_store="file"'],
    refreshed: refreshedAuth,
  },
  env: {},
  hosts: ["chatgpt.com", "auth.openai.com"],
  instructions: "Codex zeigt gleich eine Adresse und einen Code. Öffne die Adresse im Browser, melde dich mit deinem ChatGPT-Konto an und gib den Code ein. Die Anmeldung per Gerätecode muss in den Sicherheitseinstellungen von ChatGPT erlaubt sein.",
  extract: (raw) => {
    const login = auth(raw);
    return login ? write(login) : null;
  },
  accepts: (model) => EFFORTS.includes(model),
  command: (tier, model) => [
    // The container is the sandbox. No user config and no rules: nothing an earlier run left behind counts.
    "codex", "exec", "--json", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check", "--dangerously-bypass-approvals-and-sandbox",
    "-c", 'cli_auth_credentials_store="file"', "-c", `model_reasoning_effort="${model && EFFORTS.includes(model) ? model : EFFORT[tier]}"`, "-",
  ],
  reader: () => new CodexStream(),
  failure: commonFailure,
};
