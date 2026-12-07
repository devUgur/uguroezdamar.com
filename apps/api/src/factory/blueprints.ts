import { MANIFEST_PATH, MANIFEST_SCHEMA_URL } from "../environments/manifest.ts";
import type { ProfileId } from "../profiles/catalog.ts";
import lock from "./starter/package-lock.json" with { type: "json" };

/**
 * What the factory builds (project factory plan B2; ADR 0072). A blueprint is fixed and versioned here: the same
 * answers give the same files, no model writes a line of them, and a test checks that the manifest they carry is
 * one the platform accepts. The starter lives in this repository instead of a template repository, so there is no
 * second repository to keep current and no extra right at GitHub; `starter/package-lock.json` pins every package
 * the first deployment installs.
 */
export const BLUEPRINT_IDS = ["worker-app", "repository"] as const;
export type BlueprintId = (typeof BLUEPRINT_IDS)[number];
export const isBlueprintId = (value: unknown): value is BlueprintId => typeof value === "string" && (BLUEPRINT_IDS as readonly string[]).includes(value);

/** The tag of the platform's deploy workflow a new project calls (.github/workflows/project-deploy.yml). */
export const WORKFLOW_TAG = "env-v2";
export const DEV_BRANCH = "dev";
/** The one app of the starter; a second app is a ticket of the project, not a question of the factory. */
export const STARTER_APP = "web";
const WRANGLER = "4.168.0";
const COMPATIBILITY_DATE = "2026-11-01";

export interface StarterFile {
  path: string;
  content: string;
}

export interface StarterInput {
  /** Name of the repository: lower case, the Worker's name starts with it. */
  slug: string;
  /** The project's name as people read it. */
  name: string;
  /** Ugur's sentence. */
  wish: string;
  /** The GitHub account that owns the repository. */
  owner: string;
  /** The platform's repository, whose deploy workflow the project calls. */
  platformRepo: string;
  /** Where the workflow fetches the project's variables (this API's origin). */
  vault: string;
}

export interface Blueprint {
  id: BlueprintId;
  label: string;
  summary: string;
  /** Kinds of projects it fits (profiles/catalog.ts); it is offered for these. */
  profiles: readonly ProfileId[];
  /** Whether it comes with a dev environment: then agents work from dev, and the factory waits for the first address. */
  environment: boolean;
  /** Variables the first deployment needs on the dev stage, by name. */
  needs: readonly string[];
  files(input: StarterInput): StarterFile[];
}

/** Name of the dev Worker of a project: the one resource at the hosting provider the starter creates. */
export const devWorker = (slug: string): string => `${slug}-${STARTER_APP}-dev`;
export const productionWorker = (slug: string): string => `${slug}-${STARTER_APP}`;

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

function workerSource(input: StarterInput): string {
  const title = JSON.stringify(input.name);
  return `// Der Einstieg der App. Die Plattform prüft nach jedem Deployment /api/health.
interface Env {
  /** production, dev oder preview: gesetzt in wrangler.jsonc. */
  STAGE?: string;
}

const TITLE = ${title};

const page = (stage: string) => \`<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>\${TITLE}</title>
  </head>
  <body>
    <main>
      <h1>\${TITLE}</h1>
      <p>Die Umgebung \${stage} läuft. Hier entsteht das Projekt.</p>
    </main>
  </body>
</html>\`;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const stage = env.STAGE ?? "production";
    const { pathname } = new URL(request.url);
    if (pathname === "/api/health") return Response.json({ ok: true, stage });
    if (pathname === "/") return new Response(page(stage), { headers: { "content-type": "text/html; charset=utf-8" } });
    return new Response("Nicht gefunden", { status: 404 });
  },
};
`;
}

function workerApp(input: StarterInput): StarterFile[] {
  const lockfile = structuredClone(lock) as { name: string; packages: Record<string, { name?: string }> };
  lockfile.name = input.slug;
  if (lockfile.packages[""]) lockfile.packages[""].name = input.slug;
  return [
    {
      path: "package.json",
      content: json({ name: input.slug, private: true, type: "module", scripts: { dev: "wrangler dev" }, devDependencies: { wrangler: WRANGLER } }),
    },
    { path: "package-lock.json", content: json(lockfile) },
    {
      path: "wrangler.jsonc",
      content: json({
        $schema: "node_modules/wrangler/config-schema.json",
        name: productionWorker(input.slug),
        main: "src/index.ts",
        compatibility_date: COMPATIBILITY_DATE,
        vars: { STAGE: "production" },
        env: { dev: { name: devWorker(input.slug), workers_dev: true, preview_urls: true, vars: { STAGE: "dev" }, previews: { vars: { STAGE: "preview" } } } },
      }),
    },
    { path: "src/index.ts", content: workerSource(input) },
    {
      path: MANIFEST_PATH,
      content: json({ $schema: MANIFEST_SCHEMA_URL, apps: [{ id: STARTER_APP, path: ".", kind: "web", target: "cloudflare-workers", preview: true, health: "/api/health" }] }),
    },
    {
      path: ".github/workflows/deploy.yml",
      content: `# Angelegt von der Projektfabrik. Der Ablauf selbst liegt in der Plattform; hier steht nur, wann er läuft.
name: Deploy
on:
  push: { branches: [main, ${DEV_BRANCH}] }
  pull_request: { types: [opened, synchronize, reopened, closed] }
permissions: { contents: read, deployments: write, pull-requests: read, id-token: write }
jobs:
  deploy:
    uses: ${input.platformRepo}/.github/workflows/project-deploy.yml@${WORKFLOW_TAG}
    with:
      vault: ${input.vault}
    secrets: inherit
`,
    },
    { path: ".github/CODEOWNERS", content: `# Ablauf und Manifest ändert nur der Owner.\n/.github/ @${input.owner}\n` },
    { path: ".gitignore", content: "node_modules/\n.wrangler/\ndist/\n.dev.vars\n" },
    {
      path: "README.md",
      content: `# ${input.name}

${input.wish}

## Umgebungen

| Stufe | Wann | Worker |
| --- | --- | --- |
| Dev | Push auf \`${DEV_BRANCH}\` | \`${devWorker(input.slug)}\` |
| Vorschau | je Pull Request nach \`${DEV_BRANCH}\` | Vorschau des Dev-Workers |
| Produktion | Push auf \`main\`, nur per Pull Request nach Freigabe | \`${productionWorker(input.slug)}\` |

Die Adressen stehen im Office in der Projektakte. Variablen liegen im Tresor der Plattform, nicht in diesem Repository.

## Lokal

\`\`\`bash
npm ci
npm run dev
\`\`\`
`,
    },
  ];
}

export const BLUEPRINTS: Record<BlueprintId, Blueprint> = {
  "worker-app": {
    id: "worker-app",
    label: "Web-App auf Cloudflare Workers",
    summary: "Repository mit einer lauffähigen App, Dev-Adresse auf workers.dev und einer Vorschau je Pull Request.",
    profiles: ["web-app", "website", "service"],
    environment: true,
    needs: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"],
    files: workerApp,
  },
  repository: {
    id: "repository",
    label: "Nur Repository",
    summary: "Leeres Repository mit README. Das Team entscheidet im ersten Ticket, womit gebaut wird; eine Umgebung kommt später.",
    profiles: [],
    environment: false,
    needs: [],
    files: () => [],
  },
};

/** The blueprints offered for a kind of project: those made for it first, the bare repository always. */
export function blueprintsFor(profile: ProfileId | null): Blueprint[] {
  return BLUEPRINT_IDS.map((id) => BLUEPRINTS[id]).filter((blueprint) => !blueprint.profiles.length || (profile !== null && blueprint.profiles.includes(profile)));
}
