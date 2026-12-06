import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Project } from "../apps/office/src/features/projects/types";
import type { ProjectVariablesData } from "../apps/office/src/features/projects/variable-queries";
import { nameRows, type MatrixRow, type VariableEntry } from "../apps/office/src/features/projects/variable-types";
import { VariablesTab } from "../apps/office/src/features/projects/ui/variables/VariablesTab";

/** Structure plan S5: the part Variablen of a project's file. Names, stages and origins; never a secret value. */
const now = Math.floor(Date.now() / 1000);
const entry = (more: Partial<VariableEntry> & Pick<VariableEntry, "name" | "stage">): VariableEntry => ({ kind: "secret", test: false, version: 1, note: null, updatedBy: "ugur", updatedAt: now - 60, ...more });

const own: VariableEntry[] = [
  entry({ name: "SITE_URL", stage: "all", kind: "plain", value: "https://example.test" }),
  entry({ name: "STRIPE_KEY", stage: "all", test: true }),
  entry({ name: "STRIPE_KEY", stage: "production", version: 3 }),
];
const matrix: MatrixRow[] = [
  { name: "ONLY_PROD", stages: { development: null, preview: null, production: { origin: { from: "group", stage: "production", groupId: "g1", groupName: "Sentry" }, kind: "secret", test: false } } },
  { name: "SITE_URL", stages: { development: { origin: { from: "project", stage: "all" }, kind: "plain", test: false }, preview: { origin: { from: "project", stage: "all" }, kind: "plain", test: false }, production: { origin: { from: "project", stage: "all" }, kind: "plain", test: false } } },
  { name: "STRIPE_KEY", stages: { development: { origin: { from: "project", stage: "all" }, kind: "secret", test: true }, preview: { origin: { from: "project", stage: "all" }, kind: "secret", test: true }, production: { origin: { from: "project", stage: "production" }, kind: "secret", test: false } } },
];

const project = { id: "rc", name: "Repoan" } as Project;
const data = (more: Partial<ProjectVariablesData> = {}): ProjectVariablesData => ({
  canManage: true,
  view: { own, groups: [{ id: "g1", name: "Sentry", note: null, variables: 1 }], matrix, limits: { variables: 500, valueBytes: 32_768 } },
  error: null,
  tokens: [{ id: "t1", name: "GitHub Actions", stage: "production", createdAt: now - 3_600, expiresAt: now + 86_400, lastUsedAt: null, createdBy: "ugur" }],
  audit: [{ id: 2, action: "reveal", name: "STRIPE_KEY", stage: "production", actor: "ugur", detail: "Fassung 3", at: now - 30 }],
  groups: [
    { id: "g1", name: "Sentry", note: null, variables: 1, projects: [{ id: "rc", name: "Repoan" }] },
    { id: "g2", name: "Stripe Test", note: null, variables: 4, projects: [] },
  ],
  selected: null,
  diff: null,
  exportUrl: "https://api.example.test/api/variables/export",
  now,
  ...more,
});

describe("the table Name × Stufe", () => {
  it("says for every stage whether the value is the project's own, inherited or missing", () => {
    const rows = nameRows(own, matrix);
    expect(rows.map((row) => row.name)).toEqual(["ONLY_PROD", "SITE_URL", "STRIPE_KEY"]);
    const cells = (name: string) => Object.fromEntries(Object.entries(rows.find((row) => row.name === name)?.cells ?? {}).map(([stage, cell]) => [stage, cell.state === "inherited" ? cell.label : cell.state]));
    expect(cells("STRIPE_KEY")).toEqual({ all: "own", development: "von Alle", preview: "von Alle", production: "own" });
    expect(cells("ONLY_PROD")).toEqual({ all: "none", development: "missing", preview: "missing", production: "Gruppe Sentry" });
    expect(rows.find((row) => row.name === "STRIPE_KEY")?.test).toBe(true);
    expect(rows.find((row) => row.name === "SITE_URL")?.kind).toBe("plain");
  });

  it("reads a group, which resolves nothing: a stage without its own value takes the one for all", () => {
    const rows = nameRows([entry({ name: "DSN", stage: "all" }), entry({ name: "ONLY_DEV", stage: "development" })]);
    expect(rows.find((row) => row.name === "DSN")?.cells.production).toEqual({ state: "inherited", label: "von Alle" });
    expect(rows.find((row) => row.name === "ONLY_DEV")?.cells.production).toEqual({ state: "missing" });
  });
});

describe("the part Variablen", () => {
  it("shows names, stages, origins, groups, tokens and the log", () => {
    const html = renderToStaticMarkup(<VariablesTab project={project} data={data()} />);
    for (const text of ["STRIPE_KEY", "ONLY_PROD", "Gruppe Sentry", "von Alle", "fehlt", "https://example.test", "GitHub Actions", "aufgedeckt", "Stripe Test (4)", "Variable setzen", "Stufen vergleichen"]) {
      expect(html, text).toContain(text);
    }
    // A name opens in the page, at its own address.
    expect(html).toContain('href="/settings/projects/rc?tab=variables&amp;name=STRIPE_KEY#variable"');
    // The form that sets a value is never filled with one.
    expect(html).not.toMatch(/<textarea[^>]*>[^<]+<\/textarea>/);
  });

  it("opens a name with its versions and compares two stages", () => {
    const selected = {
      name: "STRIPE_KEY",
      entries: [
        {
          ...own[2]!,
          versions: [
            { version: 3, kind: "secret" as const, test: false, createdBy: "ugur", createdAt: now - 60, current: true, sameAsCurrent: true },
            { version: 2, kind: "secret" as const, test: false, createdBy: "ugur", createdAt: now - 3_600, current: false, sameAsCurrent: false },
          ],
        },
      ],
    };
    const diff = { a: "development" as const, b: "production" as const, rows: [{ name: "STRIPE_KEY", a: { from: "project" as const, stage: "all" as const }, b: { from: "project" as const, stage: "production" as const }, same: false }] };
    const html = renderToStaticMarkup(<VariablesTab project={project} data={data({ selected, diff })} />);
    for (const text of ["Fassung 2", "anderer Wert", "Wiederherstellen", "Aufdecken", "Löschen", "0 gleich, 1 verschieden oder fehlend", "verschieden"]) expect(html, text).toContain(text);
  });

  it("is the owner's alone, and says when the vault does not answer", () => {
    const viewer = renderToStaticMarkup(<VariablesTab project={project} data={data({ canManage: false, view: null })} />);
    expect(viewer).toContain("nur der Owner");
    expect(viewer).not.toContain("STRIPE_KEY");
    expect(renderToStaticMarkup(<VariablesTab project={project} data={data({ view: null, error: "Der Tresor ist nicht eingerichtet (PROVIDER_KEYS_SECRET fehlt)." })} />)).toContain("PROVIDER_KEYS_SECRET fehlt");
  });
});
