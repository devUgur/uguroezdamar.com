import { z } from "zod";
import type { Tool, ToolContext } from "../tools/port.ts";
import { ToolInputError } from "../tools/port.ts";

/**
 * One contract for every tool (agent architecture audit, A1; the pattern of Mastra's createTool). A tool declares its
 * input once as a Zod object; from that come the JSON Schema the model sees, the check of every call before policy and
 * approval, and the typed arguments of `run`. Nothing else describes a tool's arguments.
 *
 * The schema the model sees is kept as small as the hand-written ones were: bounds a model cannot get wrong in a
 * harmful way (non-empty, safe integer range) are checked but not sent, because every tool spec goes into every step.
 */
export interface ToolDefinition<Input extends z.ZodObject> {
  name: string;
  description: string;
  input: Input;
  /** The tool changes something outside the platform; the policy engine decides per call whether Ugur approves. */
  requiresApproval?: boolean;
  /** Only within a project (its repository): on the company level the policy engine refuses the call. */
  requiresProject?: boolean;
  /** How much of the result the live transcript shows; the model always gets the whole result. */
  previewChars?: number;
  /** What the schema cannot say: a problem with valid-looking arguments, found before any approval. */
  check?(args: z.output<Input>): string | null;
  /** The result when the call would change nothing because it has already happened; null otherwise. Only reads. */
  already?(args: z.output<Input>, context: ToolContext): Promise<unknown>;
  /** Why the call cannot work yet, read from the world; null when it can. Only reads, asked before any approval. */
  blocked?(args: z.output<Input>, context: ToolContext): Promise<string | null>;
  run(args: z.output<Input>, context: ToolContext): Promise<unknown>;
}

/** Tool files import z from here, so the contract and its schema library stay one import. */
export { z };

/** A required piece of text: trimmed and not empty. Not for content whose whitespace matters (file content). */
export const text = () => z.string().trim().min(1);

/** owner/name of another repository to read; empty means the repository of the conversation. */
export const repoInput = () => z.string().optional().describe("owner/name, nur lesend; leer = dieses Projekt");

/**
 * Models send `null` or "" for an argument they leave out; both mean the same as leaving it out. Only the top level:
 * inside an argument (a file's content) an empty string is a value.
 */
function withoutNulls(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(args).filter(([, value]) => value !== null && value !== ""));
}

/**
 * Models send a list or an object as its JSON text (`"files": "[{…}]"`; 12.12.2026: most failed calls of
 * repo_commit_files, plan_submit and ask_owner). Where the text parses to what the argument expects, that is what was
 * meant. An argument that expects text keeps its text, whatever it contains.
 */
function unstringed<Input extends z.ZodObject>(input: Input, args: Record<string, unknown>): Record<string, unknown> {
  const shape = input.shape as Record<string, z.ZodType | undefined>;
  return Object.fromEntries(Object.entries(args).map(([key, value]) => {
    const expects = shape[key];
    if (typeof value !== "string" || !expects || !/^\s*[[{]/.test(value) || expects.safeParse(value).success) return [key, value];
    try {
      const parsed: unknown = JSON.parse(value);
      return [key, expects.safeParse(parsed).success ? parsed : value];
    } catch {
      return [key, value];
    }
  }));
}

/** What a call's arguments are parsed from: nothing left out by name, lists and objects as themselves. */
const prepared = <Input extends z.ZodObject>(input: Input, args: Record<string, unknown>) => unstringed(input, withoutNulls(args ?? {}));

function valueAt(args: unknown, path: PropertyKey[]): unknown {
  return path.reduce<unknown>((node, key) => (node && typeof node === "object" ? (node as Record<PropertyKey, unknown>)[key] : undefined), args);
}

const KIND: Record<string, string> = { string: "Text", number: "eine Zahl", boolean: "ja/nein", object: "ein Objekt" };
const kindOf = (value: unknown) => (Array.isArray(value) ? "eine Liste" : KIND[typeof value] ?? typeof value);

const EXAMPLE_CHARS = 500;

/** A small valid value for a JSON Schema node: the required fields (at least two fields, so the form shows), "…" for text. */
function exampleOf(node: unknown, depth = 0): unknown {
  if (!node || typeof node !== "object" || depth > 4) return "…";
  const schema = node as { type?: unknown; enum?: unknown[]; const?: unknown; items?: unknown; properties?: Record<string, unknown>; required?: string[]; anyOf?: unknown[] };
  if (schema.const !== undefined) return schema.const;
  if (schema.enum?.length) return schema.enum[0];
  if (schema.anyOf?.length) return exampleOf(schema.anyOf[0], depth);
  switch (schema.type) {
    case "array": return [exampleOf(schema.items, depth + 1)];
    case "object": {
      const all = Object.keys(schema.properties ?? {});
      const required = schema.required ?? [];
      const names = required.length >= 2 ? required : all.filter((name, index) => required.includes(name) || index < 2);
      return Object.fromEntries(names.map((name) => [name, exampleOf(schema.properties?.[name], depth + 1)]));
    }
    case "number": case "integer": return 1;
    case "boolean": return true;
    default: return "…";
  }
}

/**
 * The form of the argument a problem is in, as one small example (efficiency plan E9). A model that only hears
 * "missing" sends the same call again; one that sees the form corrects it. "" for plain text and for forms too long
 * to help.
 */
export function formOf(input: z.ZodObject, argument: string): string {
  const node = (modelSchema(input).properties as Record<string, unknown> | undefined)?.[argument];
  const type = (node as { type?: unknown } | undefined)?.type;
  if (type !== "array" && type !== "object") return "";
  const example = JSON.stringify(exampleOf(node));
  return example.length > EXAMPLE_CHARS ? "" : ` Form von "${argument}": ${example}`;
}

function where(path: PropertyKey[]): string {
  return path.reduce<string>((label, key) => (typeof key === "number" ? `${label}[${key}]` : label ? `${label}.${String(key)}` : String(key)), "");
}

/** The first problem of a failed parse, in the words the agents read (German, like every tool message). */
export function describeIssue(issue: z.core.$ZodIssue, args?: Record<string, unknown>): string {
  const name = where(issue.path);
  switch (issue.code) {
    case "invalid_type": {
      // Zod leaves the input out of an issue: without the arguments a wrong type read as "missing" (12.12.2026).
      const given = args ? valueAt(args, issue.path) : (issue as { input?: unknown }).input;
      if (given === undefined) return `Argument "${name}" fehlt.`;
      return args ? `Argument "${name}": erwartet ${issue.expected}, bekommen ${kindOf(given)}.` : `Argument "${name}": erwartet ${issue.expected}.`;
    }
    case "invalid_value":
      return `Argument "${name}": erlaubt ist ${issue.values.map((value) => String(value)).join(", ")}.`;
    case "too_small":
      if (issue.origin === "string" && Number(issue.minimum) <= 1) return `Argument "${name}" fehlt oder ist leer.`;
      if (issue.origin === "array" && Number(issue.minimum) <= 1) return `Argument "${name}": mindestens ein Eintrag.`;
      return `Argument "${name}": mindestens ${String(issue.minimum)}${issue.origin === "string" ? " Zeichen" : issue.origin === "array" ? " Einträge" : ""}.`;
    case "too_big":
      return `Argument "${name}": höchstens ${String(issue.maximum)}${issue.origin === "string" ? " Zeichen" : issue.origin === "array" ? " Einträge" : ""}.`;
    default:
      return name ? `Argument "${name}": ${issue.message}` : issue.message;
  }
}

/** Parses a call's arguments; throws the first problem as a ToolInputError, which the loop returns to the model. */
export function parseInput<Input extends z.ZodObject>(input: Input, args: Record<string, unknown>): z.output<Input> {
  const given = prepared(input, args);
  const parsed = input.safeParse(given);
  if (!parsed.success) throw new ToolInputError(problemOf(input, parsed.error.issues[0]!, given));
  return parsed.data;
}

/** The first problem of a call with the form of the argument it is in. */
function problemOf(input: z.ZodObject, issue: z.core.$ZodIssue, given: Record<string, unknown>): string {
  const argument = issue.path[0];
  return `${describeIssue(issue, given)}${typeof argument === "string" ? formOf(input, argument) : ""}`;
}

const DROPPED = new Set(["$schema", "additionalProperties"]);

/** Removes what costs tokens and tells the model nothing it needs; validation still enforces it. */
function compact(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(compact);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (DROPPED.has(key)) continue;
    if ((key === "minLength" || key === "minItems") && value === 1) continue;
    if (key === "minimum" && value === Number.MIN_SAFE_INTEGER) continue;
    if (key === "maximum" && value === Number.MAX_SAFE_INTEGER) continue;
    out[key] = compact(value);
  }
  return out;
}

/** The JSON Schema of a tool's arguments, as the model sees it. */
export function modelSchema(input: z.ZodObject): Record<string, unknown> {
  return compact(z.toJSONSchema(input, { io: "input", unrepresentable: "any" })) as Record<string, unknown>;
}

export function defineTool<Input extends z.ZodObject>(definition: ToolDefinition<Input>): Tool {
  const { input } = definition;
  return {
    spec: { name: definition.name, description: definition.description, parameters: modelSchema(input) },
    input,
    ...(definition.requiresApproval ? { requiresApproval: true } : {}),
    ...(definition.requiresProject ? { requiresProject: true } : {}),
    ...(definition.previewChars ? { previewChars: definition.previewChars } : {}),
    check(args) {
      const given = prepared(input, args);
      const parsed = input.safeParse(given);
      if (!parsed.success) return problemOf(input, parsed.error.issues[0]!, given);
      return definition.check?.(parsed.data) ?? null;
    },
    ...(definition.already
      ? { already: async (args: Record<string, unknown>, context: ToolContext) => definition.already!(parseInput(input, args), context) }
      : {}),
    ...(definition.blocked
      ? { blocked: async (args: Record<string, unknown>, context: ToolContext) => definition.blocked!(parseInput(input, args), context) }
      : {}),
    // Async, so a bad call is a rejected promise like every other failure of a tool, never a synchronous throw.
    run: async (args, context) => definition.run(parseInput(input, args), context),
  };
}
