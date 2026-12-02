import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Roles and skills are files (audit of 02.12.2026, step 3): `definitions/agents/<id>/AGENT.md`, `definitions/skills/<id>/SKILL.md`
 * (the Agent Skills format) and `definitions/rules/<name>.md`. A Worker has no file system, so this script turns them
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
    allowed(metadata, ["roles", "steps", "profiles"], file);
    if (need(fields, "name", file) !== id) throw new Error(`${file}: name muss der Ordner sein (${id}).`);
    return { id, description: need(fields, "description", file), roles: list(metadata.roles), steps: list(metadata.steps), profiles: list(metadata.profiles), rules: bullets(body, file) };
  });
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
    "export interface SkillFile {",
    "  id: string;",
    "  description: string;",
    "  roles: string[];",
    "  steps: string[];",
    "  profiles: string[];",
    "  rules: string[];",
    "}",
    "",
    `export const RULE_FILES: Record<string, string[]> = ${JSON.stringify(rules, null, 2)};`,
    "",
    `export const ROLE_FILES: RoleFile[] = ${JSON.stringify(roles, null, 2)};`,
    "",
    `export const SKILL_FILES: SkillFile[] = ${JSON.stringify(skills, null, 2)};`,
    "",
  ].join("\n");
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  writeFileSync(GENERATED, buildDefinitions());
  console.log(`[definitions] ${GENERATED}`);
}
