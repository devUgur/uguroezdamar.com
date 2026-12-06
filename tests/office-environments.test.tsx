import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { EnvironmentChips } from "../apps/office/src/features/agents/ui/projects/EnvironmentChips";
import { TaskEnvironments } from "../apps/office/src/features/agents/ui/board/TaskEnvironments";
import type { TaskPreview } from "../apps/office/src/features/agents/types";
import type { EnvironmentSlot, ProjectEnvironments } from "../apps/office/src/features/projects/types";
import { Environments } from "../apps/office/src/features/projects/ui/Environments";

/** ADR 0063, E2: the project's apps with production, dev and previews, and the links on the project card. */
const now = Math.floor(Date.now() / 1000);
const slot = (more: Partial<EnvironmentSlot>): EnvironmentSlot => ({
  slot: "dev",
  stage: "dev",
  environment: "api-dev",
  url: "https://api-dev.uguroezdamar.com",
  state: "active",
  sha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
  ref: "dev",
  updatedAt: now - 3_600,
  pull: null,
  deployment: { id: 1, state: "success", url: null, logUrl: "https://github.com/devUgur/uguroezdamar.com/actions/runs/1", creator: "devUgur", createdAt: now - 3_600 },
  tickets: [],
  ...more,
});
const data = (apps: ProjectEnvironments["apps"], manifest: Partial<ProjectEnvironments["manifest"]> = {}): ProjectEnvironments => ({
  repo: "devUgur/uguroezdamar.com",
  manifest: { path: ".github/platform.json", state: "present", ref: "dev", error: null, readAt: now, ...manifest },
  apps,
});
const app = (id: string, environments: EnvironmentSlot[]) => ({ id, kind: "api", target: "cloudflare-workers", path: `apps/${id}`, health: null, preview: true, source: "manifest" as const, environments });

describe("the block Umgebungen", () => {
  it("shows each app's stages as links with commit, age and the tickets they brought", () => {
    const html = renderToStaticMarkup(
      <Environments
        previews={{ available: false, previews: [] }}
        data={data([
          app("api", [
            slot({ slot: "production", stage: "production", url: "https://api.uguroezdamar.com", state: "failed" }),
            slot({ tickets: [{ id: "t1", key: "UGR-42", title: "Tafel" }, { id: "t2", key: "UGR-43", title: "Chips" }, { id: "t3", key: "UGR-44", title: "Ticket" }, { id: "t4", key: "UGR-45", title: "Doku" }] }),
            slot({ slot: "pr-7", stage: "preview", url: "https://pr-7.example.workers.dev", pull: { number: 7, title: "Neue Karte", state: "open", url: null } }),
          ]),
        ])}
      />,
    );
    expect(html).toContain('href="https://api-dev.uguroezdamar.com"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain("api-dev.uguroezdamar.com");
    expect(html).toContain("a1b2c3d");
    expect(html).toContain("vor 1 Std.");
    expect(html).toContain("UGR-42");
    expect(html).toContain("+1");
    expect(html).toContain("#7 Neue Karte");
    // A preview says how long it lives.
    expect(html).toContain("geschlossen ist");
    // A failed stage links its log.
    expect(html).toContain('aria-label="fehlgeschlagen"');
    expect(html).toContain(">Log<");
    expect(html).toContain("Gewollt laut");
  });

  it("says what is missing: a broken manifest, or no environment yet", () => {
    expect(renderToStaticMarkup(<Environments previews={{ available: false, previews: [] }} data={data([], { state: "invalid", error: "apps[0].kind: web | api" })} />)).toContain("fehlerhaft");
    const empty = renderToStaticMarkup(<Environments previews={{ available: false, previews: [] }} data={data([], { state: "absent" })} />);
    expect(empty).toContain("Noch keine Umgebung");
    expect(empty).toContain("Namen der GitHub-Umgebungen");
    expect(renderToStaticMarkup(<Environments previews={{ available: false, previews: [] }} data={null} />)).toContain("nicht abrufbar");
  });
});

describe("the project card's chips", () => {
  it("links production and dev and counts the previews", () => {
    const html = renderToStaticMarkup(
      <EnvironmentChips projectId="uguroezdamar" overview={{ projectId: "uguroezdamar", app: "site", apps: 4, production: { url: "https://uguroezdamar.com", state: "active" }, dev: { url: "https://dev.example.com", state: "pending" }, previews: 3 }} />,
    );
    expect(html).toContain('href="https://uguroezdamar.com"');
    expect(html).toContain('title="site · Dev: https://dev.example.com"');
    expect(html).toContain("3 Vorschauen");
    expect(html).toContain('href="/settings/projects/uguroezdamar?tab=apps#umgebungen"');
    expect(renderToStaticMarkup(<EnvironmentChips projectId="x" overview={{ projectId: "x", app: "app", apps: 1, production: null, dev: null, previews: 0 }} />)).toBe("");
  });
});

describe("the ticket's environments", () => {
  const preview = (more: Partial<TaskPreview>): TaskPreview => ({
    projectId: "mnp",
    app: "web",
    url: "https://pr-26-mnp-web-dev.uguroezdamar.workers.dev",
    state: "active",
    sha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    updatedAt: now - 600,
    current: true,
    pull: { number: 26, title: "Vorschau-Test", url: "https://github.com/devUgur/mein-neues-projekt/pull/26" },
    ...more,
  });
  const stage = { since: now - 7_200, sha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678", url: "https://mnp-web-dev.uguroezdamar.workers.dev", state: "active" };

  it("opens the preview of its pull request and links dev where the work runs", () => {
    const html = renderToStaticMarkup(<TaskEnvironments deployed={{ apps: [{ projectId: "mnp", app: "web", dev: stage, production: null }], previews: [preview({})] }} />);
    expect(html).toContain('href="https://pr-26-mnp-web-dev.uguroezdamar.workers.dev"');
    expect(html).toContain("Vorschau öffnen");
    expect(html).toContain("neuester Stand");
    expect(html).toContain('href="https://github.com/devUgur/mein-neues-projekt/pull/26"');
    expect(html).toContain('href="https://mnp-web-dev.uguroezdamar.workers.dev"');
    expect(html).toContain("Produktion –");
  });

  it("says when the preview still shows an older commit or was left standing", () => {
    expect(renderToStaticMarkup(<TaskEnvironments deployed={{ apps: [], previews: [preview({ current: false })] }} />)).toContain("zeigt noch a1b2c3d");
    expect(renderToStaticMarkup(<TaskEnvironments deployed={{ apps: [], previews: [preview({ updatedAt: now - 20 * 86_400 })] }} />)).toContain("seit 20 Tagen unverändert");
    // Two apps name theirs.
    expect(renderToStaticMarkup(<TaskEnvironments deployed={{ apps: [], previews: [preview({}), preview({ app: "api" })] }} />)).toContain("Vorschau api · #26");
    expect(renderToStaticMarkup(<TaskEnvironments deployed={{ apps: [], previews: [] }} />)).toBe("");
  });
});
