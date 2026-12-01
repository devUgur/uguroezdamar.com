import { CODER_TEXT_CHARS, type CoderLine, cut } from "../commands/coder-stream.ts";
import { redactOutput } from "../commands/node-job.ts";
import { commonFailure, type CoderAdapter, type CoderReader } from "./port.ts";

const KEEP = 20_000;

/**
 * Copilot's `--silent` text. Its JSON lines are not documented, so nothing is built on them: the text goes live as it
 * is written and is the answer at the end. Copilot reports no tokens here.
 */
export class TextStream implements CoderReader {
  private text = "";
  private partial = "";

  /** Whole lines only: a secret cut in two by a chunk would slip past the redaction. */
  push(chunk: string): CoderLine[] {
    const parts = (this.partial + chunk).split("\n");
    this.partial = parts.pop() ?? "";
    if (!parts.length) return [];
    const delta = redactOutput(`${parts.join("\n")}\n`);
    this.text = (this.text + delta).slice(-KEEP);
    return [{ items: [], delta }];
  }

  end(): CoderLine[] {
    this.text = (this.text + redactOutput(this.partial)).slice(-KEEP);
    this.partial = "";
    const text = this.text.trim();
    return text ? [{ items: [{ kind: "text", step: 1, text: cut(text, CODER_TEXT_CHARS) }], result: { text, ok: true } }] : [];
  }
}

/**
 * Copilot CLI with the owner's Copilot plan. It takes a fine-grained token whose only permission is "Copilot Requests":
 * it cannot read or write a repository, so the rule that the node has no GitHub access still holds.
 */
export const copilot: CoderAdapter = {
  id: "copilot",
  label: "GitHub Copilot",
  cli: "copilot",
  package: "@github/copilot",
  version: "1.0.117",
  credential: { kind: "env", variable: "COPILOT_GITHUB_TOKEN" },
  env: { COPILOT_HOME: "/home/node/.copilot", COPILOT_AUTO_UPDATE: "false" },
  // Which of the API hosts answers depends on the plan.
  hosts: ["api.github.com", "api.githubcopilot.com", "api.individual.githubcopilot.com", "api.business.githubcopilot.com", "api.enterprise.githubcopilot.com"],
  instructions: "Lege unter github.com/settings/personal-access-tokens/new einen feingranularen Token an: ohne Repositories, einzige Berechtigung (Konto) „Copilot Requests“. Kopiere ihn.",
  extract: (text) => text.match(/(?<![A-Za-z0-9_])github_pat_[A-Za-z0-9_]{40,250}(?![A-Za-z0-9_])/)?.[0] ?? null,
  // No built-in MCP servers: the GitHub one would work with the token. The model stays the plan's default.
  accepts: () => false,
  command: () => ["copilot", "--silent", "--allow-all", "--no-ask-user", "--no-color", "--no-auto-update", "--disable-builtin-mcps", "--secret-env-vars=COPILOT_GITHUB_TOKEN"],
  reader: () => new TextStream(),
  failure: commonFailure,
};
