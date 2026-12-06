/**
 * Where a GitHub deployment belongs (ADR 0063, E1): which app, which stage and which slot of the project's environment
 * table. Pure, so a new manifest can place every stored deployment again.
 *
 * Names GitHub knows:
 * - `<app>-<stage>` from GitHub Actions (api-dev, office-production, web-preview, web-pr-12);
 * - `<stage>` alone in a project with one app;
 * - `Production – <project>` and `Preview – <project>` from Vercel. Vercel builds every branch as a preview: the one of
 *   the integration branch's head is the dev stage, the one of a pull request its preview, others have no slot (UV7).
 */
export type Stage = "production" | "dev" | "preview";

export interface Placement {
  app: string;
  stage: Stage;
  /** production, dev or pr-<n>; null when the deployment has no place (a branch without a pull request). */
  slot: string | null;
}

/** What was known about a deployment when it arrived. */
export interface DeploymentFacts {
  environment: string;
  pull: number | null;
  /** Its commit was the head of the integration branch, or its ref is that branch. */
  integrationHead: boolean;
}

/** The apps of the manifest, or null while the project has none (then apps are observed from the names). */
export type KnownApps = { id: string; vercelProject: string | null }[] | null;

const STAGES: Record<string, Stage> = { production: "production", prod: "production", dev: "dev", development: "dev", staging: "dev", preview: "preview" };
const VERCEL = /^(production|preview)\s+[–—-]\s+(.+)$/i;
const SUFFIX = /^(.+?)[-_](production|prod|development|dev|staging|preview|pr-(\d{1,7}))$/i;
/** The app of a single-app project without a manifest. */
export const SINGLE_APP = "app";

function slotOf(stage: Stage, facts: DeploymentFacts, pullInName: number | null): Placement["slot"] {
  if (stage !== "preview") return stage;
  const pull = pullInName ?? facts.pull;
  return pull ? `pr-${pull}` : null;
}

export function placeDeployment(facts: DeploymentFacts, apps: KnownApps): Placement | null {
  const name = facts.environment.trim();
  const vercel = VERCEL.exec(name);
  if (vercel) {
    const project = (vercel[2] ?? "").trim().toLowerCase();
    const app = apps ? apps.find((entry) => entry.vercelProject === project)?.id : project;
    if (!app) return null;
    if ((vercel[1] ?? "").toLowerCase() === "production") return { app, stage: "production", slot: "production" };
    if (facts.integrationHead) return { app, stage: "dev", slot: "dev" };
    return { app, stage: "preview", slot: facts.pull ? `pr-${facts.pull}` : null };
  }
  const suffix = SUFFIX.exec(name);
  if (suffix) {
    const prefix = (suffix[1] ?? "").toLowerCase();
    const pullInName = suffix[3] ? Number(suffix[3]) : null;
    const stage = pullInName ? "preview" : STAGES[(suffix[2] ?? "").toLowerCase()];
    const app = apps ? apps.find((entry) => entry.id === prefix)?.id : prefix;
    if (app && stage) return { app, stage, slot: slotOf(stage, facts, pullInName) };
  }
  const alone = STAGES[name.toLowerCase()];
  if (alone) {
    const app = apps ? (apps.length === 1 ? apps[0]?.id : undefined) : SINGLE_APP;
    if (app) return { app, stage: alone, slot: slotOf(alone, facts, null) };
  }
  return null;
}
