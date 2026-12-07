// Asks the platform's vault for the variables of this run's stage and hands them to the steps that follow. The job
// shows the identity GitHub signs for it (OIDC); the vault decides project and stage from that. No dependencies: the
// action runs straight from this repository's tag. A value is never printed; names are.
import { randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";
import { commandData, envText, prepare, withFallback } from "./vault.mjs";

const env = process.env;
const input = (name) => env[`INPUT_${name.toUpperCase()}`]?.trim() ?? "";

function fail(message) {
  console.log(`::error::${commandData(message)}`);
  process.exit(1);
}

/** One more try for a network fault or a 5xx; an answer that refuses is final. */
async function ask(url, bearer, timeout) {
  let last = "";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { accept: "application/json", authorization: `Bearer ${bearer}` }, signal: AbortSignal.timeout(timeout) });
      if (response.status < 500) return response;
      last = `HTTP ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
  }
  return fail(`${new URL(url).host} antwortet nicht (${last}).`);
}

const vault = input("vault").replace(/\/+$/, "");
let entries = [];
if (vault) {
  if (!/^https:\/\/[^/?#\s]+$/.test(vault)) fail("vault muss die Adresse der Plattform sein: https://… ohne Pfad.");
  const requestUrl = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const requestToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!requestUrl || !requestToken) {
    fail("Der Lauf kann sich nicht ausweisen: Der aufrufende Workflow braucht permissions: id-token: write. Pull Requests aus Forks bekommen keine Identität.");
  }
  const issued = await ask(`${requestUrl}&audience=${encodeURIComponent(vault)}`, requestToken, 15_000);
  const identity = issued.ok ? (await issued.json().catch(() => null))?.value : null;
  if (typeof identity !== "string" || !identity) fail(`GitHub gab dem Lauf keine Identität (HTTP ${issued.status}).`);
  console.log(`::add-mask::${identity}`);

  const response = await ask(`${vault}/api/variables/workflow`, identity, 20_000);
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) fail(`Der Tresor gab keine Variablen (HTTP ${response.status}${typeof body?.error === "string" ? `: ${body.error}` : ""})`);
  const prepared = prepare(body);
  // Masked before anything is written or named.
  for (const mask of prepared.masks) console.log(`::add-mask::${commandData(mask)}`);
  for (const name of prepared.skipped) console.log(`::warning::${name} aus dem Tresor wird nicht übernommen: Der Name gehört dem Ablauf.`);
  entries = prepared.entries;
  console.log(`Aus dem Tresor, Stufe ${prepared.stage}: ${entries.length} ${entries.length === 1 ? "Variable" : "Variablen"}${entries.length ? ` (${entries.map((entry) => entry.name).join(", ")})` : ""}.`);
} else {
  console.log("Kein Tresor angegeben: Die Zugänge kommen aus den Secrets des Repositorys.");
}

const all = withFallback(entries, { CLOUDFLARE_API_TOKEN: input("cloudflare_api_token"), CLOUDFLARE_ACCOUNT_ID: input("cloudflare_account_id") });
const fromSecrets = all.slice(entries.length).map((entry) => entry.name);
if (vault && fromSecrets.length) console.log(`Aus den Secrets des Repositorys: ${fromSecrets.join(", ")}.`);
appendFileSync(env.GITHUB_ENV, envText(all, () => randomBytes(16).toString("hex")));
