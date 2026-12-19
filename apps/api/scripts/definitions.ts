import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Roles and skills are files (audit of 02.12.2026, step 3): `definitions/agents/<id>/AGENT.md`, `definitions/skills/<id>/SKILL.md`
 * (the Agent Skills format) and `definitions/rules/<name>.md`. So are the workflows (orchestration plan O1, 03.12.2026):
 * `definitions/flows/<id>/FLOW.md` and one file `<n>-<step>.md` per step, in order. A Worker has no file system, so this script turns them
 * into one TypeScript module the runtime imports; a test fails when the module is older than the files.
 *
 *   pnpm --filter @ugur/api definitions
 *
 * The front matter is plain `key: value` lines, lists are comma-separated, `metadata:` holds indented keys. No YAML
 * library: what the files may contain is exactly what this parser reads, and anything else is an error here, not a
 * surprise in a prompt.
 */
const ROOT = join(import.meta.dirname, "..", "definitions");
export const GENERATED = join(import.meta.dirname, "..", "src", "definitions.generated.ts");

interface Parsed {
  fields: Record<string, string>;
  metadata: Record<string, string>;
  body: string;
}

export function parseDefinition(source: string, file: string): Parsed {
  const text = source.replace(/\r\n/g, "\n");
  const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) throw new Error(`${file}: Kopf fehlt (--- … ---).`);
  const fields: Record<string, string> = {};
  const metadata: Record<string, string> = {};
  let inMetadata = false;
  for (const line of (match[1] ?? "").split("\n")) {
    if (!line.trim()) continue;
    const entry = line.match(/^(\s*)([a-z][a-z-]*):\s?(.*)$/);
    if (!entry) throw new Error(`${file}: Zeile im Kopf nicht lesbar: ${line}`);
    const [, indent, key, value] = entry as unknown as [string, string, string, string];
    if (indent) {
      if (!inMetadata) throw new Error(`${file}: eingerückte Zeile außerhalb von metadata: ${line}`);
      metadata[key] = value.trim();
    } else if (key === "metadata") {
      inMetadata = true;
    } else {
      inMetadata = false;
      fields[key] = value.trim();
    }
  }
  return { fields, metadata, body: (match[2] ?? "").trimEnd() };
}

const list = (value: string | undefined): string[] => (value ? value.split(",").map((entry) => entry.trim()).filter(Boolean) : []);
const bullets = (body: string, file: string): string[] => {
  const lines = body.split("\n").filter((line) => line.trim());
  if (!lines.length || !lines.every((line) => line.startsWith("- "))) throw new Error(`${file}: erwartet wird eine Liste, eine Regel je Zeile mit „- “.`);
  return lines.map((line) => line.slice(2).trim());
};
const need = (fields: Record<string, string>, key: string, file: string): string => {
  const value = fields[key];
  if (!value) throw new Error(`${file}: „${key}“ fehlt im Kopf.`);
  return value;
};
const allowed = (fields: Record<string, string>, keys: readonly string[], file: string) => {
  for (const key of Object.keys(fields)) if (!keys.includes(key)) throw new Error(`${file}: unbekanntes Feld „${key}“ (erlaubt: ${keys.join(", ")}).`);
};
/** What a step hands on; the engine acts on this, never on a step's name (orchestration plan O1). */
export const PRODUCES = ["code", "verdict", "notes", "plan", "goal", "patch", "design", "report"] as const;
/** What a step reads besides the task: the project's goal, the team's capacity, the PRODUCT.md template, only its own round, the last sprint's report. */
export const READS = ["goal", "capacity", "product-template", "own-round", "sprint-report"] as const;
export const BRIEFS = ["intake", "plan", "implement"] as const;
export const FINISHES = ["owner", "autonomy", "empty-patch", "report"] as const;
/** What starts a flow by itself (efficiency plan E18): the CI of the integration branch is red, or the time has come. */
export const STARTS = ["check_failed", "schedule"] as const;
/** Who switched it on when nobody said anything for a project: the project's mode, or nobody. */
export const SWITCHES = ["autopilot", "off"] as const;
const TICKET_STATUSES = ["ready", "backlog"] as const;
const TICKET_PRIORITIES = ["urgent", "high", "normal", "low"] as const;
const START_FIELDS = ["switch", "every-days", "max-per-day"];
const REPORT_FIELDS = ["tickets", "ticket-status", "ticket-priority"];
const ARTIFACTS: readonly string[] = ["notes", "plan", "goal", "patch", "design"];
/** A step after which the flow holds until Ugur approves its result (orchestration plan O4: the design). */
export const GATES = ["owner"] as const;
/** A step that runs only when the initiative asks for it: "design" when it has a user interface (O4). */
export const WHENS = ["design"] as const;

function oneOf<T extends string>(value: string, options: readonly T[], what: string, file: string): T {
  if (!(options as readonly string[]).includes(value)) throw new Error(`${file}: ${what} „${value}“ gibt es nicht (erlaubt: ${options.join(", ")}).`);
  return value as T;
}

function whole(fields: Record<string, string>, key: string, min: number, max: number, file: string): number {
  const value = Number(need(fields, key, file));
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${file}: ${key} ist eine ganze Zahl von ${min} bis ${max}.`);
  return value;
}

/** How a flow starts by itself; null: only a person or the autopilot starts it. */
function readStart(fields: Record<string, string>, file: string) {
  if (fields.start === undefined) {
    for (const key of START_FIELDS) if (fields[key] !== undefined) throw new Error(`${file}: „${key}“ braucht „start“.`);
    return null;
  }
  const event = oneOf(fields.start, STARTS, "start", file);
  if (event !== "schedule" && fields["every-days"] !== undefined) throw new Error(`${file}: every-days gibt es nur mit start: schedule.`);
  return {
    event,
    switch: oneOf(need(fields, "switch", file), SWITCHES, "switch", file),
    everyDays: event === "schedule" ? whole(fields, "every-days", 1, 90, file) : null,
    maxPerDay: whole(fields, "max-per-day", 1, 10, file),
  };
}

/** What becomes of a report's findings: at most this many tickets, where they lie and how urgent they are. */
function readReport(fields: Record<string, string>, finish: string, file: string) {
  if (finish !== "report") {
    for (const key of REPORT_FIELDS) if (fields[key] !== undefined) throw new Error(`${file}: „${key}“ gibt es nur mit finish: report.`);
    return null;
  }
  return {
    maxTickets: whole(fields, "tickets", 0, 10, file),
    status: oneOf(need(fields, "ticket-status", file), TICKET_STATUSES, "ticket-status", file),
    priority: oneOf(need(fields, "ticket-priority", file), TICKET_PRIORITIES, "ticket-priority", file),
  };
}

/** The flows below `root` (definitions/flows), checked against the roles there are; exported for its test. */
export function readFlows(roleIds: readonly string[], root = join(ROOT, "flows")) {
  const ids = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  const flows = ids.map((id) => {
    const dir = join(root, id);
    const file = `flows/${id}/FLOW.md`;
    const { fields, body } = parseDefinition(readFileSync(join(dir, "FLOW.md"), "utf8"), file);
    allowed(fields, ["name", "order", "label", "on", "subject", "finish", "draft", "changes", "max-files", "start", ...START_FIELDS, ...REPORT_FIELDS], file);
    const order = Number(need(fields, "order", file));
    if (!Number.isInteger(order) || order < 1) throw new Error(`${file}: order ist der Platz in der Kette, eine ganze Zahl ab 1.`);
    if (need(fields, "name", file) !== id) throw new Error(`${file}: name muss der Ordner sein (${id}).`);
    const on = oneOf(need(fields, "on", file), ["ticket", "initiative"] as const, "on", file);
    const names = readdirSync(dir).filter((name) => name !== "FLOW.md" && name.endsWith(".md")).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
    const steps = names.map((name, index) => {
      const stepFile = `flows/${id}/${name}`;
      const order = name.match(/^(\d+)-([a-z][a-z-]*)\.md$/);
      if (!order || Number(order[1]) !== index + 1) throw new Error(`${stepFile}: Schritte heißen <n>-<name>.md, n von 1 an ohne Lücke.`);
      const parsed = parseDefinition(readFileSync(join(dir, name), "utf8"), stepFile);
      allowed(parsed.fields, ["name", "label", "role", "produces", "brief", "reads", "redrafts", "gate", "when"], stepFile);
      if (need(parsed.fields, "name", stepFile) !== order[2]) throw new Error(`${stepFile}: name muss der Dateiname ohne Nummer sein (${order[2]}).`);
      const role = oneOf(need(parsed.fields, "role", stepFile), roleIds, "Rolle", stepFile);
      const produces = oneOf(need(parsed.fields, "produces", stepFile), PRODUCES, "Ergebnis", stepFile);
      // A ticket's flow delivers code and judges it; an initiative's flow writes what Ugur reads and approves.
      if ((on === "ticket") === ARTIFACTS.includes(produces)) throw new Error(`${stepFile}: ${produces} passt nicht zu einem Ablauf auf ${on}.`);
      if (!parsed.body) throw new Error(`${stepFile}: die Anweisung fehlt.`);
      return {
        id: order[2],
        label: need(parsed.fields, "label", stepFile),
        role,
        produces,
        brief: parsed.fields.brief ? oneOf(parsed.fields.brief, BRIEFS, "brief", stepFile) : null,
        reads: list(parsed.fields.reads).map((entry) => oneOf(entry, READS, "Eingang", stepFile)),
        redrafts: parsed.fields.redrafts === "true",
        gate: parsed.fields.gate ? oneOf(parsed.fields.gate, GATES, "gate", stepFile) : null,
        when: parsed.fields.when ? oneOf(parsed.fields.when, WHENS, "when", stepFile) : null,
        instruction: parsed.body,
      };
    });
    if (!steps.length) throw new Error(`flows/${id}: der Ablauf hat keinen Schritt.`);
    const verdict = steps.findIndex((step) => step.produces === "verdict");
    // Work sent back after a verdict goes to the step that wrote the code, so there is exactly one, before it.
    if (steps.filter((step) => step.produces === "code").length > 1) throw new Error(`flows/${id}: höchstens ein Schritt mit Ergebnis code.`);
    if (verdict >= 0 && !steps.slice(0, verdict).some((step) => step.produces === "code")) throw new Error(`flows/${id}: vor einem Urteil (verdict) steht ein Schritt mit Ergebnis code.`);
    const finish = oneOf(need(fields, "finish", file), FINISHES, "finish", file);
    const start = readStart(fields, file);
    const reports = steps.filter((step) => step.produces === "report");
    // A report changes nothing: its flow has no code, and a flow that starts by itself ends in one (plan, section 10).
    if ((finish === "report") !== (reports.length > 0)) throw new Error(`${file}: finish: report und ein Schritt mit Ergebnis report gehören zusammen.`);
    if (reports.length && (reports.length > 1 || steps.at(-1)?.produces !== "report" || steps.length > 1)) throw new Error(`flows/${id}: ein Ablauf mit Bericht hat genau einen Schritt.`);
    if (start && finish !== "report") throw new Error(`${file}: Was von selbst startet, endet mit einem Bericht (finish: report).`);
    const subject = fields.subject ?? null;
    if (on === "initiative" && !subject) throw new Error(`${file}: „subject“ fehlt im Kopf.`);
    // A small job (orchestration plan O2): after a green run the platform counts the changed files of the pull request.
    const maxFiles = fields["max-files"] === undefined ? null : Number(fields["max-files"]);
    if (maxFiles !== null && (!Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > 20)) throw new Error(`${file}: max-files ist eine ganze Zahl von 1 bis 20.`);
    if (maxFiles !== null && !steps.some((step) => step.produces === "code")) throw new Error(`${file}: max-files braucht einen Schritt mit Ergebnis code.`);
    return {
      id,
      order,
      label: need(fields, "label", file),
      on,
      subject,
      finish,
      start,
      report: readReport(fields, finish, file),
      draft: fields.draft ?? null,
      changes: fields.changes ?? null,
      maxFiles,
      revision: body || null,
      steps,
    };
  });
  // In the order of the chain (goal, planning, delivery, review), as the office lists them.
  const sorted = flows.sort((a, b) => a.order - b.order);
  const twice = sorted.find((flow, index) => sorted[index + 1]?.order === flow.order);
  if (twice) throw new Error(`flows: order ${twice.order} steht zweimal.`);
  return sorted.map(({ order: _order, ...flow }) => flow);
}

const folders = (kind: string): string[] => readdirSync(join(ROOT, kind), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();

/** The module the runtime imports, built from the files as they are now. */
export function buildDefinitions(): string {
  const rules = Object.fromEntries(
    readdirSync(join(ROOT, "rules")).filter((name) => name.endsWith(".md")).sort().map((name) => {
      const file = `rules/${name}`;
      return [name.replace(/\.md$/, ""), bullets(readFileSync(join(ROOT, "rules", name), "utf8").replace(/\r\n/g, "\n").trimEnd(), file)];
    }),
  );
  const roles = folders("agents").map((id) => {
    const file = `agents/${id}/AGENT.md`;
    const { fields, body } = parseDefinition(readFileSync(join(ROOT, "agents", id, "AGENT.md"), "utf8"), file);
    allowed(fields, ["name", "title", "description", "model", "tools", "rules", "notes", "project-notes"], file);
    if (need(fields, "name", file) !== id) throw new Error(`${file}: name muss der Ordner sein (${id}).`);
    if (fields.rules && !rules[fields.rules]) throw new Error(`${file}: Regeln „${fields.rules}“ gibt es nicht.`);
    if (!body) throw new Error(`${file}: der Text der Rolle fehlt.`);
    return {
      id,
      name: need(fields, "title", file),
      summary: need(fields, "description", file),
      modelAlias: need(fields, "model", file),
      tools: list(need(fields, "tools", file)),
      rules: fields.rules ?? null,
      notes: fields.notes ?? null,
      projectNotes: fields["project-notes"] !== "false",
      body,
    };
  });
  const skills = folders("skills").map((id) => {
    const file = `skills/${id}/SKILL.md`;
    const { fields, metadata, body } = parseDefinition(readFileSync(join(ROOT, "skills", id, "SKILL.md"), "utf8"), file);
    allowed(fields, ["name", "description"], file);
    allowed(metadata, ["roles", "steps", "profiles", "load"], file);
    if (metadata.load !== undefined && metadata.load !== "demand") throw new Error(`${file}: load kennt nur „demand“.`);
    if (need(fields, "name", file) !== id) throw new Error(`${file}: name muss der Ordner sein (${id}).`);
    return { id, description: need(fields, "description", file), roles: list(metadata.roles), steps: list(metadata.steps), profiles: list(metadata.profiles), ...(metadata.load ? { load: "demand" as const } : {}), rules: bullets(body, file) };
  });
  const flowFiles = readFlows(roles.map((role) => role.id));
  return [
    "// Generated from apps/api/definitions by `pnpm --filter @ugur/api definitions`. Do not edit: change the files and run it again.",
    'import type { ToolName } from "./tools/names.ts";',
    "",
    "export interface RoleFile {",
    "  id: string;",
    "  name: string;",
    "  summary: string;",
    "  modelAlias: string;",
    "  tools: ToolName[];",
    "  /** The shared rules added below the role's text; null: the text is the whole prompt. */",
    "  rules: string | null;",
    "  /** The heading the project's notes get; null: the role never shows them. */",
    "  notes: string | null;",
    "  projectNotes: boolean;",
    "  body: string;",
    "}",
    "",
    "export interface FlowStepFile {",
    "  id: string;",
    "  label: string;",
    "  role: string;",
    `  produces: ${PRODUCES.map((entry) => JSON.stringify(entry)).join(" | ")};`,
    `  brief: ${BRIEFS.map((entry) => JSON.stringify(entry)).join(" | ")} | null;`,
    `  reads: (${READS.map((entry) => JSON.stringify(entry)).join(" | ")})[];`,
    "  redrafts: boolean;",
    `  gate: ${GATES.map((entry) => JSON.stringify(entry)).join(" | ")} | null;`,
    `  when: ${WHENS.map((entry) => JSON.stringify(entry)).join(" | ")} | null;`,
    "  instruction: string;",
    "}",
    "",
    "export interface FlowFile {",
    "  id: string;",
    "  label: string;",
    '  on: "ticket" | "initiative";',
    "  /** How the flow starts by itself; null: a person or the autopilot starts it. */",
    `  start: { event: ${STARTS.map((entry) => JSON.stringify(entry)).join(" | ")}; switch: ${SWITCHES.map((entry) => JSON.stringify(entry)).join(" | ")}; everyDays: number | null; maxPerDay: number } | null;`,
    "  /** What becomes of the findings of a flow that ends with a report. */",
    `  report: { maxTickets: number; status: ${TICKET_STATUSES.map((entry) => JSON.stringify(entry)).join(" | ")}; priority: ${TICKET_PRIORITIES.map((entry) => JSON.stringify(entry)).join(" | ")} } | null;`,
    "  subject: string | null;",
    `  finish: ${FINISHES.map((entry) => JSON.stringify(entry)).join(" | ")};`,
    "  draft: string | null;",
    "  changes: string | null;",
    "  /** At most this many changed files and no protected ones; more waits for Ugur. */",
    "  maxFiles: number | null;",
    "  revision: string | null;",
    "  steps: FlowStepFile[];",
    "}",
    "",
    "export interface SkillFile {",
    "  id: string;",
    "  description: string;",
    "  roles: string[];",
    "  steps: string[];",
    "  profiles: string[];",
    "  /** Only its line stands in a step's prompt; the rules come with skill_read. */",
    '  load?: "demand";',
    "  rules: string[];",
    "}",
    "",
    `export const RULE_FILES: Record<string, string[]> = ${JSON.stringify(rules, null, 2)};`,
    "",
    `export const ROLE_FILES: RoleFile[] = ${JSON.stringify(roles, null, 2)};`,
    "",
    `export const SKILL_FILES: SkillFile[] = ${JSON.stringify(skills, null, 2)};`,
    "",
    `export const FLOW_FILES: FlowFile[] = ${JSON.stringify(flowFiles, null, 2)};`,
    "",
  ].join("\n");
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  writeFileSync(GENERATED, buildDefinitions());
  console.log(`[definitions] ${GENERATED}`);
}
