import { parseArgs } from "node:util";
import { db } from "./commands/db.ts";
import { dev, localRun } from "./commands/dev.ts";
import { doctor } from "./commands/doctor.ts";
import { killPorts } from "./commands/kill-ports.ts";
import {
  secretsAudit,
  secretsCopy,
  secretsGenerate,
  secretsImport,
  secretsPrune,
  secretsRun,
  secretsSet,
} from "./commands/secrets.ts";
import { hostingEnv, hostingSetup, hostingStatus } from "./commands/hosting.ts";
import { apiSecrets } from "./commands/api.ts";
import { cloudflare } from "./commands/cloudflare.ts";
import { environmentCheck } from "./commands/environment.ts";
import { cloudflareSync, cloudflareUsageReport } from "./commands/cloudflare-usage.ts";
import { setup } from "./commands/setup.ts";
import { githubAutolinks, hooks, ticket } from "./commands/trace.ts";
import { traceDelivery, traceStatus, traceSync } from "./commands/trace-status.ts";
import { autopilot } from "./commands/autopilot.ts";
import { report } from "./commands/report.ts";
import { vars } from "./commands/vars.ts";
import { apiKeys } from "./commands/api-keys.ts";
import { smoke } from "./commands/smoke.ts";
import { run } from "./lib/exec.ts";
import { accessHint, withSecrets } from "./lib/infisical.ts";
import { parseStage, STAGES, type Stage } from "./lib/stages.ts";
import { discoverProjects, draftProject, inspectProject } from "./commands/projects.ts";
import { nodeCoder } from "./commands/node-coder.ts";
import { nodeStatus, nodeUp } from "./commands/node-up.ts";
import { connectNode, inspectNode, pairNode } from "./commands/node.ts";

const HELP = `uguroezdamar.com CLI — pnpm ugur <command>

  Three commands cover a computer from the first day on:
  setup [--check]            To develop here: checks every tool and login, installs and signs in what is missing
                             (the browser opens one after the other), compares the accounts, then offers "node up"
      [--relink]             Choose a different Infisical project
      [--skip-node]          Do not offer "node up" at the end
                             (--check only reports and changes nothing)
  node up [--portal <url>]   To work here: makes this computer a workplace and connects it, whatever state it is
                             in: starts Docker, pairs it in the browser (again, if the Office removed it), signs a
                             coding CLI in with your plan, stays connected until Ctrl+C. The same after a restart
  doctor                     Shows both: what developing needs and what the workplace lacks. Changes nothing
  cf login | whoami          Cloudflare: Wrangler profile bound to this checkout, checked against the account
  env check [dir …]          Environment profile of a project across its repositories: manifest, secret store, accounts
                             in apps/api/wrangler.jsonc (the global Wrangler login stays untouched)
  cf usage                   Cloudflare: plan, limits, use of the billing period and the most expensive queries
  cf sync [--apply]          Hand the account's plan to the agent API, so the settings show its real limits
                             (--stage dev|prod for one; pnpm dev:office does it for dev by itself)
  dev [--filter site|portal] Run the site with dev secrets injected and localhost addresses
      [--all]                (--filter portal for the portal, --all for both)
  kill:ports [ports…] [--all] [-p <port>]  Stop processes listening on local app ports (3100, 3101, 3102, 3103, 4983 by default)
  run -- <cmd>               Run a command with secrets and localhost addresses (e.g. a local build)
  smoke --site <url>         Check a deployment over HTTP: commit, database, client address,
      [--portal <url>]       refusals. Stores nothing. --commit <sha> pins the expected commit
      [--api <url>]          Agent API: the Git mirror has the head of the integration branch and no GitHub
      [--project <id>]       delivery is dead (default project uguroezdamar; token from API_SERVICE_TOKEN or --stage)
  hosting status             Compare the two Vercel projects with what the repository expects
  hosting setup [--apply]    Manual go-live for production, protection bypass for the smoke run
  hosting env [--apply]      Copy an app's secrets from Infisical --stage to its Vercel environment
  projects discover         List public repositories owned by gh auth (read-only / dry run)
      [--apply]              Sync allowlisted repository metadata to Neon dev; never deletes
  projects inspect <owner>/<repo>  Read selected public metadata and a bounded README excerpt; no persistence
  projects draft <owner>/<repo> --slug <slug>  Prepare a local schema-valid draft; --apply writes, never publishes
  node status                The workplace alone: Docker, pairing (asked of the platform), plans, connection
  node up <code>             "node up" with a one-time code from the portal instead of the browser
  node coder login [plan]    Add a plan to this workplace: asks which (claude, codex, copilot, zai, or a local
                             model in ollama or lmstudio while its server runs) and leads through
  node coder login <cli> --api-key   Sign the CLI in with an API key instead of a plan (billed per token; claude)
  node coder name <cli>      Name the account behind a sign-in, as the Office shows it (e.g. "Max privat")
  node coder list            AI CLIs on this machine and which of them this workplace may use
  node coder test <cli>      Ask the CLI one question in its container with the stored sign-in
  node coder test <cli> --record   Also print which kinds of lines and fields the CLI sends (no text, no sign-in)
  node coder logout <cli>    Delete the stored sign-in from this machine (revoke it at the provider yourself)
  node inspect               Read-only snapshot of local CPU, memory, Docker, GPU and loopback model services
                             (node join and node start are older names of node up; node connect <id> and node pair
                             are its two halves, for a machine with several identities)
  secrets audit              Compare Infisical with the secrets manifest (names only)
  secrets set <KEY>          Set a declared key from a hidden prompt (both stages unless --stage)
  secrets generate [--apply] Create missing random keys and tokens; --rotate replaces existing ones
  secrets copy <KEY…>        Copy keys between stages: --from dev --to prod [--apply] [--overwrite]
  secrets import <file>      Move declared keys from a .env file into Infisical [--apply] [--overwrite]
  secrets prune [--apply]    Remove retired keys
  secrets run -- <cmd>       Run a command with the stage's secrets exactly as stored
  ticket [UGR-42 | clear]    The ticket this checkout works on; commits get "Refs: UGR-42" (with the hook)
  hooks on | off [--replace] Git hook that adds the ticket key to commits (core.hooksPath=tooling/git-hooks)
  github autolinks [--apply] On GitHub, every project key (UGR-<num>) links to the ticket in the office of --stage
  trace status [<project>]   Git tracing per project on --stage: webhook, head at GitHub and in the mirror,
                             failed and dead deliveries, closings waiting on CI. Exit 1 on a problem
  trace sync <project>       Read the project's repository again (as the owner)
  trace retry | dismiss <id> Run a failed delivery from GitHub again, or give it up (ids in trace status)
  autopilot [status]         Per project on --stage: switched on, paused, last steps of the autopilot (ADR 0067)
  autopilot mode <p> <mode>  How the project runs: aus | begleitet | selbststaendig (ADR 0071): switch and level together
  autopilot on|off <p|all>   Short for mode: "on" is begleitet (selbststaendig stays so), "off" is aus. The platform
                             then takes the next step itself (goal, plan, review, sprints); release and CI stay yours
  autopilot run [<project>]  One tick now instead of waiting for the 5-minute clock
  report <project> [--days 7] Throughput per day on --stage: tickets finished and laid back, runs, cost, QA verdicts,
                             and the most frequent reasons why work did not go on. Reads only
  vars ls|set|rm|diff <p>    Variables of a project in the vault of the agent API (ADR 0065), per stage: all,
                             development, preview, production. Values come from a hidden prompt or stdin
  vars run <p> <stufe> -- <cmd>  Run a command with the stage's variables, for that process only
  vars import <p> <stufe>    NAME=value lines from stdin (--apply)
  vars group ls|create|set|attach <g>  Shared groups: one value, e.g. the hoster access, for several projects
  vars token ls|create|revoke <p>  Read tokens for CI: one project, one stage (pnpm ugur vars for details)
  vars backup init|ls|now|pull|verify|restore  Backups of the vault, sealed to the owner's key file (ADR 0075)
  vars sync <p> [<stufe>]    Pass the vault's variables on to the Vercel project of each app (--apply; ADR 0077)
  vars client install|check <ordner>  The vault's client for a repository outside this one (ADR 0078)
  api secrets [--apply]      Secrets of the agent API (names only); --apply creates one service token per
      [--rotate]             stage in GitHub and Infisical, sets API_URL, asks for optional keys, deploys dev
  api keys status|begin|rotate|finish  Replace PROVIDER_KEYS_SECRET without losing a stored value (ADR 0076)
  db provision [--apply]     Neon project, a branch per stage, connection strings → Infisical
  db generate | check        Create a migration / verify none is missing (offline)
  db migrate | studio        Apply migrations / open Drizzle Studio on --stage
  admin create <email>       Create an owner account (password from a hidden prompt)
  admin set-password <email> Change a password and sign the account out everywhere
  admin list | unlock        Show accounts / clear failed login attempts

Options:  --stage dev|prod   (default: dev)      Destructive or cloud-changing commands are dry runs
                                                 until you add --apply.
`;

const separator = process.argv.indexOf("--");
const argv = process.argv.slice(2, separator === -1 ? undefined : separator);
const passthrough = separator === -1 ? [] : process.argv.slice(separator + 1);

const { values, positionals } = parseArgs({
  args: argv,
  allowPositionals: true,
  options: {
    stage: { type: "string" },
    filter: { type: "string", multiple: true },
    port: { type: "string", multiple: true, short: "p" },
    from: { type: "string" },
    to: { type: "string" },
    overwrite: { type: "boolean", default: false },
    rotate: { type: "boolean", default: false },
    relink: { type: "boolean", default: false },
    check: { type: "boolean", default: false },
    "skip-node": { type: "boolean", default: false },
    replace: { type: "boolean", default: false },
    all: { type: "boolean", default: false },
    site: { type: "string" },
    portal: { type: "string" },
    api: { type: "string" },
    project: { type: "string" },
    slug: { type: "string" },
    commit: { type: "string" },
    apply: { type: "boolean", default: false },
    "api-key": { type: "boolean", default: false },
    record: { type: "boolean", default: false },
    plain: { type: "boolean", default: false },
    test: { type: "boolean", default: false },
    days: { type: "string" },
    repo: { type: "string" },
    local: { type: "boolean", default: false },
    purpose: { type: "string" },
    only: { type: "string" },
    grace: { type: "string" },
    key: { type: "string" },
    file: { type: "string" },
    out: { type: "string" },
    help: { type: "boolean", short: "h", default: false },
  },
});

const [command, sub] = positionals;

async function main(): Promise<number> {
  if (values.help || !command) {
    console.log(HELP);
    return 0;
  }
  if (command === "kill:ports" || command === "kill-ports" || (command === "kill" && sub === "ports")) {
    const cliPorts = [
      ...(values.port ?? []),
      ...(command === "kill" && sub === "ports" ? positionals.slice(2) : positionals.slice(1)),
    ];
    return killPorts({ ports: cliPorts, all: values.all });
  }
  const stage = parseStage(values.stage);
  // The second word of these is a value (a ticket key) or a switch, not a subcommand.
  if (command === "ticket") return ticket(sub, stage);
  if (command === "hooks") return hooks(sub, values.replace);
  if (command === "autopilot") return autopilot(stage, sub, positionals[2], positionals[3]);
  if (command === "report") return report(stage, sub, values.days);
  if (command === "vars") return vars(stage, positionals.slice(1), passthrough, { plain: values.plain, test: values.test, apply: values.apply, days: values.days, repo: values.repo, key: values.key, file: values.file, out: values.out, local: values.local, purpose: values.purpose, only: values.only, grace: values.grace });
  switch (`${command} ${sub ?? ""}`.trim()) {
    case "setup":
      return setup({ relink: values.relink, check: values.check, skipNode: values["skip-node"], stage });
    case "doctor":
      return doctor(stage);
    case "dev":
      return dev(values.filter ?? [], { all: values.all });
    case "smoke":
      return smoke({ site: values.site, portal: values.portal, api: values.api, project: values.project, commit: values.commit, stage });
    case "trace status":
      return traceStatus(stage, positionals[2]);
    case "trace sync":
      return traceSync(stage, positionals[2]);
    case "trace retry":
    case "trace dismiss":
      return traceDelivery(stage, positionals[1] as "retry" | "dismiss", positionals[2]);
    case "run":
      return localRun(stage, passthrough);
    case "hosting status":
      return hostingStatus();
    case "hosting setup":
      return hostingSetup(values.apply);
    case "hosting env":
      return hostingEnv(stage, values.apply);
    case "projects discover":
      return discoverProjects(values.apply, stage);
    case "projects inspect":
      return inspectProject(positionals[2] ?? "");
    case "projects draft":
      return draftProject(positionals[2] ?? "", values.slug ?? "", values.apply);
    case "node inspect":
      return inspectNode();
    // One command for the first day and for every day after; "join" and "start" are its names from before.
    case "node":
    case "node up":
    case "node join":
    case "node start":
      return nodeUp(stage, { code: positionals[2], portal: values.portal });
    case "node status":
      return nodeStatus(stage);
    case "node pair":
      return (await pairNode(stage)) ? 0 : 1;
    case "node connect":
      return connectNode(stage, positionals[2] ?? "");
    case "node coder":
      return nodeCoder(stage, positionals[2] ?? "list", positionals[3], positionals[4], { apiKey: values["api-key"], record: values.record });
    // The names from before the second CLI (ADR 0052).
    case "node coder-token":
      return nodeCoder(stage, "login", "claude", positionals[2]);
    case "node coder-test":
      return nodeCoder(stage, "test", "claude", positionals[2]);
    case "env check":
      return environmentCheck(stage, positionals.slice(2));
    case "cf login":
    case "cf whoami":
      return cloudflare(sub);
    case "cf usage":
      return cloudflareUsageReport();
    case "cf sync":
      return cloudflareSync(values.stage ? [stage] : (Object.keys(STAGES) as Stage[]), values.apply);
    case "github autolinks":
      return githubAutolinks(stage, values.apply);
    case "api secrets":
      return apiSecrets(values.apply, values.rotate);
    case "api keys":
      return apiKeys(positionals[2], values.stage ? [stage] : (Object.keys(STAGES) as Stage[]), values.apply);
    case "secrets audit":
      return secretsAudit(stage);
    case "secrets prune":
      return secretsPrune(stage, values.apply);
    case "secrets set":
      return secretsSet(positionals[2], values.stage ? [stage] : (Object.keys(STAGES) as Stage[]));
    case "secrets generate":
      return secretsGenerate(stage, values.apply, values.rotate);
    case "secrets copy":
      return secretsCopy(
        positionals.slice(2),
        parseStage(values.from, "dev"),
        parseStage(values.to, "prod"),
        values.apply,
        values.overwrite,
      );
    case "secrets import":
      return secretsImport(positionals[2], stage, values.apply, values.overwrite);
    case "secrets run":
      return secretsRun(stage, passthrough);
    default:
      if (command === "db") return db(sub, stage, values.apply, values.overwrite);
      if (command === "admin") {
        const invocation = withSecrets(stage, [
          "node",
          "tooling/cli/src/scripts/admin.ts",
          ...positionals.slice(1),
        ]);
        if (!invocation) {
          console.error(accessHint());
          return 1;
        }
        return run(...invocation).code;
      }
      console.error(`Unknown command "${positionals.join(" ")}".\n\n${HELP}`);
      return 1;
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
