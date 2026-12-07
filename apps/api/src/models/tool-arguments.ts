/**
 * The arguments of a stored tool call as every provider accepts them: one JSON object as text.
 *
 * A call whose arguments are no JSON object poisons the conversation for good: every later request carries it, and
 * strict providers refuse the whole request (07.12.2026: a Gemini answer with two calls merged into one,
 * `{"query":"…"}{"ref":"…"}`, made Mistral answer 400 "must be a valid JSON object string" and Gemini 400
 * INVALID_ARGUMENT for every following step of the developer, until the ticket waited for Ugur). What was stored stays
 * as it is; only what goes out is repaired: the first complete object in the text, else an empty one.
 */
export function wireArguments(text: string | null | undefined): string {
  const raw = (text ?? "").trim();
  if (!raw) return "{}";
  const whole = asObject(raw);
  if (whole) return raw;
  const first = firstObject(raw);
  return first ? JSON.stringify(first) : "{}";
}

/** The arguments as an object, repaired the same way (Anthropic takes them as an object). */
export function argumentsObject(text: string | null | undefined): Record<string, unknown> {
  return asObject(wireArguments(text)) ?? {};
}

function asObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The first balanced `{…}` of the text that parses as an object; strings and escapes are respected. */
function firstObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return asObject(text.slice(start, index + 1));
    }
  }
  return null;
}
