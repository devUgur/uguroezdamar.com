/**
 * What the deploy workflow does with the vault's answer (ADR 0072): which values are hidden in the log, which names
 * become environment variables of the steps that follow, and what the repository's own secrets still supply. Pure, so
 * the rules are tested without GitHub; `main.mjs` does the asking and the writing.
 */

/** Names that belong to the run itself: a variable of the vault never replaces them. */
const RESERVED = /^(GITHUB_.*|RUNNER_.*|ACTIONS_.*|INPUT_.*|NODE_OPTIONS|PATH|HOME|CI|SOURCE_SHA|PLATFORM_STAGE)$/;
const NAME = /^[A-Z_][A-Z0-9_]{0,127}$/;

/** A value as the data of a workflow command (`::add-mask::…`): the runner reads %, CR and LF as escapes. */
export const commandData = (value) => value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");

/**
 * @param {unknown} answer The body of GET /api/variables/workflow: {project, stage, variables, plain}.
 * @returns {{ stage: string, entries: { name: string, value: string }[], masks: string[], skipped: string[] }}
 */
export function prepare(answer) {
  const body = answer && typeof answer === "object" ? answer : {};
  const variables = body.variables && typeof body.variables === "object" && !Array.isArray(body.variables) ? body.variables : null;
  if (!variables) throw new Error("Die Antwort des Tresors hat keine Variablen.");
  const plain = new Set(Array.isArray(body.plain) ? body.plain : []);
  const entries = [];
  const masks = [];
  const skipped = [];
  for (const name of Object.keys(variables).sort()) {
    const value = variables[name];
    if (!NAME.test(name) || typeof value !== "string") continue;
    // Masked even when the name is skipped: the value was read, and nothing may show it.
    if (!plain.has(name)) {
      // The runner masks line by line; a secret of several lines is hidden line for line.
      for (const line of value.split("\n")) {
        const text = line.replace(/\r$/, "");
        if (text) masks.push(text);
      }
    }
    if (RESERVED.test(name)) skipped.push(name);
    else entries.push({ name, value });
  }
  return { stage: typeof body.stage === "string" ? body.stage : "", entries, masks, skipped };
}

/**
 * The repository's own secrets for what the vault did not give: a repository without vault, or a vault that holds no
 * access to the hosting.
 * @param {{ name: string, value: string }[]} entries
 * @param {Record<string, string>} secrets
 */
export function withFallback(entries, secrets) {
  const given = new Set(entries.map((entry) => entry.name));
  const added = Object.entries(secrets)
    .filter(([name, value]) => !given.has(name) && value)
    .map(([name, value]) => ({ name, value }));
  return [...entries, ...added];
}

/**
 * The lines for $GITHUB_ENV. Every value is written between a delimiter that cannot occur in it, so a value of
 * several lines, or one that looks like another assignment, stays one value.
 * @param {{ name: string, value: string }[]} entries
 * @param {() => string} randomHex
 */
export function envText(entries, randomHex) {
  let text = "";
  for (const { name, value } of entries) {
    let delimiter = `vault_${randomHex()}`;
    while (value.includes(delimiter)) delimiter = `vault_${randomHex()}`;
    text += `${name}<<${delimiter}\n${value}\n${delimiter}\n`;
  }
  return text;
}
