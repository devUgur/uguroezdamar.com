import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { onScopeRequest, projectFile, projectOfPath, requestScope, scopeInAddress, scopeOf, settingsFor, withScope } from "../apps/office/src/lib/scope";
import { levelOf, SECTIONS } from "../apps/office/src/lib/settingsMenu";
import type { Policies } from "../apps/office/src/lib/permissions";
import type { ProjectEnvironments, ProjectStanding } from "../apps/office/src/features/projects/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }) }));
vi.mock("../apps/office/src/features/autonomy/actions", () => ({ setGrace: async () => null, setAutonomy: async () => null }));
const { scopeLine } = await import("../apps/office/src/features/settings/ui/ScopeBar");
const { Standing, placeOf } = await import("../apps/office/src/features/projects/ui/Standing");
const { Addresses } = await import("../apps/office/src/features/projects/ui/Addresses");
const { RepositoryList } = await import("../apps/office/src/features/projects/ui/RepositoryList");
const { AutonomyPage } = await import("../apps/office/src/features/autonomy/ui/AutonomyPage");
const { PeriodFilter } = await import("../apps/office/src/features/usage/ui/PeriodFilter");
const { filterCount } = await import("../apps/office/src/features/usage/period");

/**
 * Structure plan S3 (section 3.5): the chosen scope holds on every page of the settings, each page says whether it
 * shows the firm or a project, a project has one file, and every setting is changed in exactly one place.
 */
describe("the scope in an address", () => {
  it("is the project the query names, and the firm for anything that cannot be an id", () => {
    expect(scopeOf({ project: "shop" })).toBe("shop");
    expect(scopeOf({ project: ["shop", "blog"] })).toBe("shop");
    expect(scopeOf(new URLSearchParams("project=shop&days=7"))).toBe("shop");
    expect(scopeOf({ project: "../etc" })).toBeNull();
    expect(scopeOf({})).toBeNull();
    expect(scopeOf(null)).toBeNull();
  });

  it("is added to and taken from an address without touching what else it says", () => {
    expect(withScope("/settings/autonomy", "shop")).toBe("/settings/autonomy?project=shop");
    expect(withScope("/settings/usage/runs?agent=qa&project=blog", "shop")).toBe("/settings/usage/runs?agent=qa&project=shop");
    expect(withScope("/settings/usage?project=blog&from=2026-12-01", null)).toBe("/settings/usage?from=2026-12-01");
    expect(withScope("/settings/projects/shop?tab=apps#umgebungen", "shop")).toBe("/settings/projects/shop?tab=apps&project=shop#umgebungen");
  });

  it("is the project of a file by its path", () => {
    expect(projectFile("shop")).toBe("/settings/projects/shop");
    expect(projectFile("shop", "apps")).toBe("/settings/projects/shop?tab=apps");
    expect(projectOfPath("/settings/projects/shop/history")).toBe("shop");
    expect(projectOfPath("/settings/projects")).toBeNull();
    // The project factory lives under the same path and is no project.
    expect(projectOfPath("/settings/projects/new")).toBeNull();
    expect(projectOfPath("/settings/projects/new/11111111-2222-4333-8444-555555555555")).toBeNull();
    expect(scopeInAddress("/settings/projects/shop", new URLSearchParams("tab=work"))).toBe("shop");
    expect(scopeInAddress("/settings/skills", new URLSearchParams("project=blog"))).toBe("blog");
  });
});

describe("where the settings belong for a scope", () => {
  it("is the same page inside of the scope", () => {
    expect(settingsFor("/settings/autonomy", "", "shop")).toBe("/settings/autonomy?project=shop");
    expect(settingsFor("/settings/autonomy", "project=shop", "shop")).toBe("/settings/autonomy?project=shop");
    expect(settingsFor("/settings/usage", "project=shop&from=2026-12-01", null)).toBe("/settings/usage?from=2026-12-01");
    expect(settingsFor("/settings/models", "", null)).toBe("/settings/models");
  });

  it("follows from one project's file to the other's, keeping the part, and to the list for the firm", () => {
    expect(settingsFor("/settings/projects/shop", "tab=work", "shop")).toBe("/settings/projects/shop?tab=work");
    expect(settingsFor("/settings/projects/shop", "tab=work&q=login", "blog")).toBe("/settings/projects/blog?tab=work");
    expect(settingsFor("/settings/projects/shop/history", "sha=abc", "blog")).toBe("/settings/projects/blog/history");
    expect(settingsFor("/settings/projects/shop", "", null)).toBe("/settings/projects");
  });

  it("reaches the office through one request, and says when nobody listens", () => {
    expect(requestScope("shop")).toBe(false);
    const heard: (string | null)[] = [];
    const stop = onScopeRequest((id) => heard.push(id));
    expect(requestScope("shop")).toBe(true);
    expect(requestScope(null)).toBe(true);
    stop();
    expect(requestScope("blog")).toBe(false);
    expect(heard).toEqual(["shop", null]);
  });
});

describe("what a page of the settings shows", () => {
  it("is declared for every section, and a project's file is always its project", () => {
    for (const section of SECTIONS) expect(["project", "firm"]).toContain(section.level);
    expect(levelOf("/settings/autonomy")).toBe("project");
    expect(levelOf("/settings/skills")).toBe("project");
    expect(levelOf("/settings/usage/runs")).toBe("project");
    expect(levelOf("/settings/usage/infrastructure")).toBe("firm");
    expect(levelOf("/settings/models")).toBe("firm");
    // Its API has no project filter yet, so the page says honestly that it shows the firm.
    expect(levelOf("/settings/quality")).toBe("firm");
    expect(levelOf("/settings/projects")).toBe("firm");
    expect(levelOf("/settings/projects/shop")).toBe("project");
    expect(levelOf("/settings")).toBe("firm");
  });

  it("is said in one sentence at the head of the page", () => {
    const shop = { id: "shop", name: "Shop" };
    expect(scopeLine("project", shop, false)).toBe("Diese Seite zeigt nur „Shop“.");
    expect(scopeLine("project", null, false)).toBe("Diese Seite zeigt alle Projekte.");
    expect(scopeLine("firm", shop, false)).toContain("ganze Firma, auch für „Shop“");
    expect(scopeLine("firm", null, false)).toBe("Diese Seite gilt für die ganze Firma.");
    expect(scopeLine("project", shop, true)).toContain("Akte dieses Projekts");
  });
});

const standing = (more: Partial<ProjectStanding> = {}): ProjectStanding => ({
  id: "shop",
  next: [{ kind: "accept", label: "Ticket abnehmen: „Login“", detail: "QA bestanden.", projectId: "shop", targetId: "t-1", on: "ticket" }],
  waiting: { code: "owner", label: "Wartet auf dich", text: "Ticket abnehmen: „Login“. Wartet auf deinen Merge." },
  waits: [{ code: "dependency", label: "Wartet auf eine Abhängigkeit", text: "Braucht zuerst „Login“.", taskId: "t-2", title: "Warenkorb" }],
  ...more,
});

describe("the standing in a project's file", () => {
  it("says why the project waits, what is due and which tickets do not run, each with the way there", () => {
    const html = renderToStaticMarkup(<Standing standing={standing()} projectId="shop" />);
    expect(html).toContain("Wartet auf dich");
    expect(html).toContain("Wartet auf deinen Merge.");
    expect(html).toContain("Jetzt dran: ");
    expect(html).toContain('href="/?project=shop&amp;view=board&amp;select=task:t-1"');
    expect(html).toContain("Warenkorb");
    expect(html).toContain("Braucht zuerst „Login“.");
    expect(html).toContain('href="/?project=shop&amp;view=board&amp;select=task:t-2"');
  });

  it("says that somebody works, keeps the list of waiting tickets short, and is honest about what it does not know", () => {
    const many = Array.from({ length: 7 }, (_, index) => ({ code: "quota", label: "Wartet auf Kontingent", text: "Obergrenze erreicht.", taskId: `t-${index}`, title: `Ticket ${index}` }));
    const working = renderToStaticMarkup(<Standing standing={standing({ waiting: null, next: [], waits: many })} projectId="shop" />);
    expect(working).toContain("Es wird gearbeitet");
    expect(working).toContain("2 weitere Tickets warten");
    expect(working).not.toContain("Ticket 5");
    // An agent API from before S2 sends the steps alone.
    const former = renderToStaticMarkup(<Standing standing={{ id: "shop", next: standing().next }} projectId="shop" />);
    expect(former).toContain("nennt noch keinen Grund");
    expect(former).toContain("Ticket abnehmen");
    expect(renderToStaticMarkup(<Standing standing={null} projectId="shop" />)).toContain("nicht abrufbar");
  });

  it("opens a goal on the page itself, an initiative in the office and anything else on the board", () => {
    expect(placeOf("shop", { on: "goal", targetId: "g-1" })).toBe("#ziel");
    expect(placeOf("shop", { on: "initiative", targetId: "i-1" })).toBe("/?project=shop&select=initiative:i-1");
    expect(placeOf("shop", { on: "sprint", targetId: "s-1" })).toBe("/?project=shop&view=board");
    expect(placeOf("shop", { targetId: "bad id" })).toBe("/?project=shop&view=board");
  });
});

describe("the addresses in a project's file", () => {
  const slot = (stage: "production" | "dev", url: string | null) => ({ slot: stage, stage, environment: stage, url, state: "active" as const, sha: null, ref: null, updatedAt: 1_764_840_000, pull: null, deployment: null, tickets: [] });
  const data: ProjectEnvironments = {
    repo: "acme/shop",
    manifest: { path: ".github/platform.json", state: "present", ref: null, error: null, readAt: null },
    apps: [{ id: "web", kind: "web", target: "vercel", path: null, health: null, preview: true, source: "manifest", environments: [slot("production", "https://shop.example"), slot("dev", null)] }],
  };

  it("names production and dev of each app, as links where there is an address", () => {
    const html = renderToStaticMarkup(<Addresses data={data} />);
    expect(html).toContain("web");
    expect(html).toContain('href="https://shop.example"');
    expect(html).toContain("Produktion");
    expect(html).toContain("Dev");
    expect(renderToStaticMarkup(<Addresses data={{ ...data, apps: [] }} />)).toContain("Noch keine App");
    expect(renderToStaticMarkup(<Addresses data={null} />)).toContain("nicht abrufbar");
  });
});

describe("one place per setting", () => {
  const policies = {
    levels: ["manual", "balanced", "high", "max"],
    classes: [{ id: "write", label: "Code schreiben", hard: false, levels: { manual: "approve", balanced: "approve", high: "allow", max: "allow" } }],
    projects: [{ projectId: "shop", level: "balanced", version: 1, mode: "off" }],
    agents: [{ id: "developer", classes: ["write"] }],
    limits: [{ agentId: "developer", projectId: null, level: "balanced", version: 2 }],
    automations: [],
  } as unknown as Policies;

  it("shows a limit under Berechtigungen and changes it at the employee, inside of the chosen project", () => {
    const html = renderToStaticMarkup(<AutonomyPage policies={policies} names={{ shop: "Shop" }} team={[{ id: "developer", name: "Entwickler" }]} autopilot={[]} scope="shop" canManage error={null} />);
    expect(html).toContain("Erweitert: Stufe des Projekts");
    expect(html).toContain("Überall höchstens");
    expect(html).toContain('href="/?project=shop&amp;select=agent:developer&amp;tab=permissions"');
    expect(html).not.toContain('aria-label="Grenze von Entwickler"');
    // The level itself is set here, while the mode is off.
    expect(html).toContain('aria-label="Stufe von Shop"');
  });

  it("removes a project in its file only: a connected repository leads there", () => {
    const repository = { fullName: "acme/shop", name: "shop", owner: "acme", private: false, fork: false, archived: false, defaultBranch: "main", description: null, projectId: "shop" };
    const html = renderToStaticMarkup(<RepositoryList repositories={[repository, { ...repository, fullName: "acme/blog", name: "blog", projectId: null }] as never} canManage onAdd={async () => ({ ok: true, message: "" })} />);
    // The list opens on the free repositories: the way to connect one.
    expect(html).toContain("Verbinden");
    expect(html).not.toContain("Entfernen");
  });

  it("chooses the project at the head of the settings, not in the filter of Verbrauch", () => {
    const html = renderToStaticMarkup(<PeriodFilter path="/settings/usage" query={{ project: "shop", agent: "qa" }} agents={[{ id: "qa", label: "QA" }]} now={Date.UTC(2026, 11, 6)} />);
    // The scope stays through every period; the filter counts only what is its own.
    expect(html).toContain('href="/settings/usage?project=shop&amp;agent=qa&amp;from=2026-12-06"');
    expect(html).toContain("1 gesetzt");
    expect(html).not.toContain("Projekt");
    expect(filterCount({ project: "shop" })).toBe(0);
    expect(filterCount({ project: "shop", agent: "qa" })).toBe(1);
  });
});
