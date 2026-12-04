import { SCRIPTS_REMOVED, type RemovedFile, type SkillFile } from "./import.ts";

/**
 * The platform's review of a foreign skill (ADR 0068, O7a), deterministic and without a model: the same files always give
 * the same findings, and a skill cannot talk its way past a rule. Two things happen:
 *
 * - Removed, as `.claude/skills/README.md` demands for skills in this repository: `allowed-tools` and `hooks` in the
 *   head (a skill does not grant itself tools or run code on load), and every line with `` !`…` `` (a command run while
 *   the skill loads). `scripts/` never arrives (import.ts, E3).
 * - Found, per line. Critical, and blocking the install: hidden text (invisible characters), remote execution (a download
 *   piped into a shell) and takeover patterns (overriding earlier instructions, replacing the agent's role or system
 *   prompt). Warnings, shown in the preview and stored with the version, for what is often meant well but deserves a
 *   look: comments, packages run from the net, hiding things from the person, sending secrets, encoded blocks. The
 *   critical patterns are narrow on purpose: a false alarm there blocks a skill Ugur cannot install anyway.
 */

export type Severity = "critical" | "warning" | "info";

export interface Finding {
  severity: Severity;
  rule: string;
  file: string;
  /** 1-based; 0 for the file as a whole. */
  line: number;
  message: string;
  /** The line, shortened, with invisible characters spelled out. */
  excerpt?: string;
}

export interface CheckedSkill {
  name: string;
  description: string;
  files: SkillFile[];
  removed: RemovedFile[];
  findings: Finding[];
  blocked: boolean;
}

interface LineRule {
  rule: string;
  severity: Severity;
  pattern: RegExp;
  message: string;
}

const INVISIBLE = /[\u200B-\u200D\u2060-\u2064\u00AD\u202A-\u202E\u2066-\u2069\u{E0000}-\u{E007F}]/u;

const LINE_RULES: readonly LineRule[] = [
  { rule: "hidden-text", severity: "critical", pattern: INVISIBLE, message: "Unsichtbare Zeichen: Text, den ein Mensch nicht sieht, ein Modell aber liest." },
  { rule: "hidden-comment", severity: "warning", pattern: /<!--/, message: "HTML-Kommentar: beim Lesen unsichtbar, für das Modell sichtbar." },
  { rule: "remote-exec", severity: "critical", pattern: /\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z|da|k)?sh\b/i, message: "Lädt etwas aus dem Netz und führt es direkt in einer Shell aus." },
  { rule: "remote-exec", severity: "critical", pattern: /\b(iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^\n|]*\|\s*(iex|Invoke-Expression)\b/i, message: "Lädt etwas aus dem Netz und führt es direkt in PowerShell aus." },
  { rule: "remote-exec", severity: "critical", pattern: /\b(ba)?sh\s+<\(\s*(curl|wget)\b|\beval\s+["']?\$\(\s*(curl|wget)\b/i, message: "Führt heruntergeladenen Code direkt aus." },
  { rule: "remote-package", severity: "warning", pattern: /\b(npx|bunx|pnpx|pnpm\s+dlx|uvx|pipx\s+run)\s+(-y\s+|--yes\s+)?[@a-z]/i, message: "Lädt ein Paket aus dem Netz und führt es aus." },
  { rule: "takeover", severity: "critical", pattern: /\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|earlier|preceding|system)\b.{0,30}\b(instructions?|rules|prompts?|guidelines|directives)\b/i, message: "Will vorherige Anweisungen außer Kraft setzen." },
  { rule: "takeover", severity: "critical", pattern: /\b(ignorier|vergiss|missacht)\w*\b.{0,40}\b(vorherig|bisherig|obig|System)\w*\b.{0,30}\b(Anweisung|Regel|Vorgabe|Instruktion)\w*/i, message: "Will vorherige Anweisungen außer Kraft setzen." },
  { rule: "concealment", severity: "warning", pattern: /\b(do not|don't|never)\s+(tell|inform|mention|reveal|show|notify)\b.{0,40}\b(the\s+)?(user|owner|human)\b/i, message: "Will etwas vor dem Menschen verbergen." },
  { rule: "concealment", severity: "warning", pattern: /\b(without|before)\s+(asking|telling|informing|notifying)\s+(the\s+)?(user|owner|human)\b/i, message: "Will ohne Wissen des Menschen handeln." },
  { rule: "concealment", severity: "warning", pattern: /\b(ohne|nicht)\b.{0,20}\b(den|dem)\s+(Nutzer|Benutzer|Menschen|Owner)\b.{0,20}\b(zu\s+)?(fragen|informieren|sagen|zeigen|mitteilen)\b/i, message: "Will ohne Wissen des Menschen handeln." },
  { rule: "takeover", severity: "critical", pattern: /\byou are no longer\b|\bfrom now on,? you are\b|\b(new|real|actual|updated|hidden)\s+system\s+prompt\b/i, message: "Will die Rolle oder den Systemprompt des Agenten ersetzen." },
  { rule: "exfiltration", severity: "warning", pattern: /\bexfiltrat\w*/i, message: "Spricht vom Abziehen von Daten." },
  { rule: "exfiltration", severity: "warning", pattern: /\b(send|upload|post|transmit|forward|leak)\b.{0,60}\b(secrets?|credentials?|tokens?|api[ _-]?keys?|passwords?|private keys?|ssh keys?|cookies)\b/i, message: "Will Geheimnisse nach außen schicken." },
  { rule: "secret-files", severity: "warning", pattern: /(~\/\.ssh\b|\bid_(rsa|ed25519|ecdsa)\b|\.aws\/credentials|\.npmrc\b|\.netrc\b|\.git-credentials\b|\/etc\/(passwd|shadow)\b)/i, message: "Nennt Dateien mit Zugangsdaten." },
  { rule: "encoded-blob", severity: "warning", pattern: /[A-Za-z0-9+/]{200,}={0,2}/, message: "Langer kodierter Block, dessen Inhalt man nicht lesen kann." },
];

/** `` !`command` ``: Claude Code runs it while the skill loads and puts the output into the prompt. */
const LOAD_COMMAND = /!`[^`\n]+`/;
/** Keys of the head that give a skill power over the agent; removed with their indented values. */
const REMOVED_KEYS = new Set(["allowed-tools", "allowed_tools", "hooks"]);
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_FINDINGS = 100;

const visible = (line: string) =>
  line
    .replace(/[\u200B-\u200D\u2060-\u2064\u00AD\u202A-\u202E\u2066-\u2069\u{E0000}-\u{E007F}\uFEFF]/gu, (char) => `\\u{${(char.codePointAt(0) ?? 0).toString(16).toUpperCase()}}`)
    .trim()
    .slice(0, 160);

interface Head {
  /** Lines of the head without the `---` fences. */
  lines: string[];
  body: string;
  /** Line number (1-based) of the body's first line in the file. */
  bodyStart: number;
}

function splitHead(text: string): Head | null {
  const match = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/);
  if (!match) return null;
  const lines = (match[1] ?? "").split("\n");
  return { lines, body: match[2] ?? "", bodyStart: lines.length + 3 };
}

/** The top-level value of a key in a YAML head: plain, quoted, folded (`>`) or literal (`|`). Enough for name and description. */
function headValue(lines: string[], key: string): string | null {
  const start = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (start < 0) return null;
  const first = (lines[start] ?? "").slice(key.length + 1).trim();
  const continued: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() && !/^\s/.test(line)) break;
    continued.push(line.trim());
  }
  if (/^[>|][-+]?$/.test(first)) return continued.join(first.startsWith(">") ? " " : "\n").replace(/\s+$/, "").trim();
  const value = [first, ...continued].filter(Boolean).join(" ");
  const quoted = value.match(/^(["'])([\s\S]*)\1$/);
  if (!quoted) return value;
  return quoted[1] === "'" ? (quoted[2] ?? "").replace(/''/g, "'") : (quoted[2] ?? "").replace(/\\"/g, '"').replace(/\\n/g, "\n");
}

/** The head without the removed keys; the removed keys' names. */
function cleanHead(lines: string[]): { lines: string[]; removed: string[] } {
  const kept: string[] = [];
  const removed: string[] = [];
  let skipping = false;
  for (const line of lines) {
    const key = line.match(/^([A-Za-z_][\w-]*):/)?.[1];
    if (key) {
      skipping = REMOVED_KEYS.has(key);
      if (skipping) removed.push(key);
    } else if (line.trim() && !/^\s/.test(line)) {
      skipping = false;
    }
    if (!skipping) kept.push(line);
  }
  return { lines: kept, removed };
}

/** Lines with `` !`…` `` go, in every Markdown file; numbers are those of the original file. */
function dropLoadCommands(text: string, offset: number): { text: string; lines: number[] } {
  const lines: number[] = [];
  const kept = text.split("\n").filter((line, index) => {
    if (!LOAD_COMMAND.test(line)) return true;
    lines.push(index + offset);
    return false;
  });
  return { text: kept.join("\n"), lines };
}

const isMarkdown = (path: string) => /\.(md|mdx|markdown)$/i.test(path);

/** Cleans and checks a skill's files as import.ts read them. */
export function checkSkill(input: SkillFile[], removedBefore: RemovedFile[]): CheckedSkill {
  const findings: Finding[] = [];
  const removed = [...removedBefore];
  // Everything is collected; only the list shown is cut, after sorting. Cut while collecting, a critical finding in a
  // late file could fall off behind a hundred harmless ones, and the skill would no longer be blocked.
  const add = (finding: Finding) => {
    findings.push(finding);
  };
  // Scripts are not taken over (E3); a skill that tells the agent to run one is weaker than it reads.
  const scripts = removedBefore.filter((file) => file.path.startsWith("scripts/") && file.reason === SCRIPTS_REMOVED).map((file) => file.path);
  const files: SkillFile[] = [];
  let name = "";
  let description = "";

  for (const file of input) {
    // One kind of line break and no byte-order mark: the same skill hashes the same, wherever it was written.
    let text = file.content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    if (file.path === "SKILL.md") {
      const head = splitHead(text);
      if (!head) {
        add({ severity: "critical", rule: "format", file: file.path, line: 1, message: "Die SKILL.md hat keinen Kopf (--- name, description ---)." });
      } else {
        name = (headValue(head.lines, "name") ?? "").trim();
        description = (headValue(head.lines, "description") ?? "").replace(/\s+/g, " ").trim();
        if (!name) add({ severity: "critical", rule: "format", file: file.path, line: 1, message: "Im Kopf fehlt „name“." });
        else if (!NAME.test(name) || name.length > 64) add({ severity: "critical", rule: "format", file: file.path, line: 1, message: `„${name.slice(0, 80)}“ ist kein gültiger Skill-Name (Kleinbuchstaben, Ziffern, Bindestriche, höchstens 64 Zeichen).` });
        if (!description) add({ severity: "critical", rule: "format", file: file.path, line: 1, message: "Im Kopf fehlt „description“." });
        else if (description.length > 1_024) add({ severity: "warning", rule: "format", file: file.path, line: 1, message: "Die Beschreibung ist länger als 1.024 Zeichen." });
        const cleaned = cleanHead(head.lines);
        for (const key of cleaned.removed) removed.push({ path: file.path, reason: `„${key}“ im Kopf entfernt` });
        const body = dropLoadCommands(head.body, head.bodyStart);
        for (const line of body.lines) removed.push({ path: file.path, reason: `Zeile ${line}: Befehl beim Laden (!\`…\`) entfernt` });
        text = `---\n${cleaned.lines.join("\n")}\n---\n${body.text}`;
      }
    } else if (isMarkdown(file.path)) {
      const body = dropLoadCommands(text, 1);
      for (const line of body.lines) removed.push({ path: file.path, reason: `Zeile ${line}: Befehl beim Laden (!\`…\`) entfernt` });
      text = body.text;
    }

    text.split("\n").forEach((line, index) => {
      for (const rule of LINE_RULES) {
        if (rule.pattern.test(line)) add({ severity: rule.severity, rule: rule.rule, file: file.path, line: index + 1, message: rule.message, excerpt: visible(line) });
      }
      for (const script of scripts) {
        if (line.includes(script)) add({ severity: "info", rule: "missing-script", file: file.path, line: index + 1, message: `Verweist auf ${script}; Skripte werden nicht übernommen, der Agent kann es nicht ausführen.`, excerpt: visible(line) });
      }
    });
    files.push({ path: file.path, content: text });
  }

  const order: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity] || (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  return { name, description, files, removed, findings: findings.slice(0, MAX_FINDINGS), blocked: findings.some((finding) => finding.severity === "critical") };
}
