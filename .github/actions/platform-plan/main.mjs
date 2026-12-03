// Reads the run's facts (event, manifest, changed files) and writes the plan as step outputs. No dependencies: the
// action runs straight from this repository's tag. The token only reads the list of changed files.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { plan } from "./plan.mjs";

const env = process.env;
const input = (name, fallback) => env[`INPUT_${name.toUpperCase()}`]?.trim() || fallback;
const api = env.GITHUB_API_URL ?? "https://api.github.com";
const repo = env.GITHUB_REPOSITORY;
const token = input("token", "");

async function get(path) {
  const response = await fetch(`${api}${path}`, {
    headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "x-github-api-version": "2022-11-28" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

/** The files the run changes; null when unknown (first push, forced push, too many files), which means all apps. */
async function changedFiles(eventName, event) {
  try {
    if (eventName === "push") {
      if (!event.before || /^0+$/.test(event.before) || event.forced) return null;
      const compare = await get(`/repos/${repo}/compare/${event.before}...${event.after}`);
      const files = compare.files ?? [];
      return files.length >= 300 ? null : files.map((file) => file.filename);
    }
    if (eventName === "pull_request" && event.action !== "closed") {
      const files = [];
      for (let page = 1; page <= 10; page++) {
        const batch = await get(`/repos/${repo}/pulls/${event.pull_request.number}/files?per_page=100&page=${page}`);
        files.push(...batch.map((file) => file.filename));
        if (batch.length < 100) return files;
      }
      return null;
    }
  } catch (error) {
    console.log(`Geänderte Dateien nicht lesbar (${error.message}); alle Apps gelten als betroffen.`);
  }
  return null;
}

const eventName = env.GITHUB_EVENT_NAME ?? "";
const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
const manifestPath = join(env.GITHUB_WORKSPACE ?? ".", ".github", "platform.json");
const manifest = existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : null;
const result = plan({
  eventName,
  event,
  refName: env.GITHUB_REF_NAME ?? "",
  productionBranch: input("production_branch", "main"),
  devBranch: input("dev_branch", "dev"),
  manifest,
  changed: await changedFiles(eventName, event),
});

const delimiter = `plan_${Date.now()}`;
appendFileSync(env.GITHUB_OUTPUT, `stage=${result.stage}\npr=${result.pr ?? ""}\napps<<${delimiter}\n${JSON.stringify(result.apps)}\n${delimiter}\n`);
const rows = result.apps.map((app) => `| ${app.id} | \`${app.path}\` | ${app.url ?? "vom Deployment"} |`).join("\n");
appendFileSync(env.GITHUB_STEP_SUMMARY, `### Plan: ${result.stage}\n\n${result.reason}\n\n${rows ? `| App | Pfad | Adresse |\n| --- | --- | --- |\n${rows}\n` : ""}`);
console.log(`${result.stage}: ${result.reason} (${result.apps.map((app) => app.id).join(", ") || "keine Apps"})`);
