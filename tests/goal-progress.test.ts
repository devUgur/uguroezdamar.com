import { describe, expect, it } from "vitest";
import { criteriaForPlanning, goalProgress, parseMilestones, progressLines, servesRef } from "../apps/api/src/projects/progress.ts";
import { goalHash } from "../apps/api/src/workflow/onboarding.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * PL7: the projects have an order, tickets a rank, and each project's progress is counted against its goal: a criterion
 * of PRODUCT.md is met once every ticket that serves it is merged.
 */
const PRODUCT = `# Shop

## Zweck
Kunden kaufen online.

## Nutzer
Kunden.

## Erfolgskriterien
- 10 Bestellungen am Tag

## Nicht-Ziele
- Marktplatz

## Leitplanken
- Nie: Zahlungsdaten speichern

## Technik
Node.

## Meilensteine

### M1: Erste Bestellung
- Ergebnis: Ein Kunde bestellt einen Artikel.
- Abnahmekriterien:
  - Der Warenkorb hält Artikel über einen Neustart.
  - Die Zahlung mit Stripe im Testmodus geht durch.
  - Die Bestätigung kommt per E-Mail.
- Appetit: zwei Sprints.

### M2: Rechnungen
- Ergebnis: Jede Bestellung hat eine Rechnung.
- Abnahmekriterien: Rechnung als PDF; Rechnungsnummer fortlaufend
- Appetit: ein Sprint.

## Offene Fragen
- keine
`;

describe("the milestones of a PRODUCT.md", () => {
  it("reads criteria as sub-bullets or as a list after the colon, and numbers them by their place", () => {
    const milestones = parseMilestones(PRODUCT);
    expect(milestones.map((milestone) => [milestone.id, milestone.title, milestone.criteria.map((criterion) => criterion.id)])).toEqual([
      ["M1", "Erste Bestellung", ["M1.1", "M1.2", "M1.3"]],
      ["M2", "Rechnungen", ["M2.1", "M2.2"]],
    ]);
    expect(milestones[1]?.criteria[0]?.text).toBe("Rechnung als PDF");
  });

  it("finds milestone and criterion in what a ticket serves", () => {
    expect(servesRef("M1.2 Zahlung mit Stripe")).toEqual({ milestone: 1, criterion: "M1.2" });
    expect(servesRef("Meilenstein M2: Rechnungen")).toEqual({ milestone: 2, criterion: null });
    expect(servesRef("Ugurs Wunsch: schneller")).toEqual({ milestone: null, criterion: null });
    expect(servesRef("HTML5 und M3U8")).toEqual({ milestone: null, criterion: null });
  });
});

async function shop() {
  const h = apiHarness();
  const sha = await goalHash(PRODUCT);
  await h.db.exec(`
    INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode, visibility) VALUES ('shop', 'owner', 'Shop', 'devUgur/shop', 'active', 'main', 'pr-only', 'private'), ('blog', 'owner', 'Blog', 'devUgur/blog', 'active', 'main', 'pr-only', 'private');
    UPDATE projects SET goal_sha = '${sha}', goal_at = unixepoch() WHERE id = 'shop';
    INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('goal', 'owner', 'shop', 'Ziel', 'done', 'initiative');
    INSERT INTO tasks (id, tenant_id, project_id, title, status, kind, milestone, criterion) VALUES
      ('a', 'owner', 'shop', 'Warenkorb speichern', 'done', 'task', 1, 'M1.1'),
      ('b', 'owner', 'shop', 'Stripe anbinden', 'done', 'task', 1, 'M1.2'),
      ('c', 'owner', 'shop', 'Stripe-Webhook', 'in_progress', 'task', 1, 'M1.2'),
      ('d', 'owner', 'shop', 'Aufräumen', 'done', 'task', NULL, NULL);
    INSERT INTO tasks (id, tenant_id, project_id, title, status, kind, description) VALUES ('e', 'owner', 'shop', 'Alte Mail', 'done', 'task', 'Mail schicken.\n\nZahlt ein auf: M1.3 Bestätigung per E-Mail')
  `);
  await h.db.prepare("INSERT INTO planning_artifacts (tenant_id, initiative_id, kind, version, content) VALUES ('owner', 'goal', 'goal', 1, ?)")
    .bind(`Bestandsaufnahme.\n\n\`\`\`product\n${PRODUCT}\`\`\``).run();
  return h;
}

describe("progress against the goal (PL7)", () => {
  it("counts a criterion as met once every ticket serving it is merged, also for tickets filed before the column", async () => {
    const h = await shop();
    const progress = (await goalProgress(h.env, "owner", "shop"))!;
    expect(progress.current).toBe("M1");
    expect(progressLines(progress)).toEqual(["M1 Erste Bestellung: 2 von 3 Kriterien"]);
    expect(progress.milestones[0]?.criteria.map((criterion) => [criterion.id, criterion.met])).toEqual([["M1.1", true], ["M1.2", false], ["M1.3", true]]);
    expect(progress.unassigned).toBe(1);
    expect(criteriaForPlanning(progress)).toContain("- M1.2 (1 von 2 Tickets fertig): Die Zahlung mit Stripe im Testmodus geht durch.");

    await h.db.exec("UPDATE tasks SET status = 'done' WHERE id = 'c'");
    const after = (await h.request("/api/projects/shop/progress")).body as { current: string };
    expect(after.current).toBe("M2");
    expect((await h.request("/api/projects/blog/progress")).body).toBeNull();
  });

  it("lets the owner order the projects", async () => {
    const h = await shop();
    expect((await h.request("/api/projects/ranking", { method: "PUT", body: { order: ["blog", "shop"] } })).status).toBe(403);
    const owner = { "x-portal-scopes": "providers:write" };
    expect((await h.request("/api/projects/ranking", { method: "PUT", body: { order: ["blog", "shop"] }, headers: owner })).status).toBe(200);
    expect(await h.db.rows("SELECT id, rank FROM projects WHERE id IN ('shop', 'blog') ORDER BY rank")).toEqual([{ id: "blog", rank: 1 }, { id: "shop", rank: 2 }]);
    await h.request("/api/projects/ranking", { method: "PUT", body: { order: ["shop"] }, headers: owner });
    expect(await h.db.rows("SELECT id, rank FROM projects WHERE id IN ('shop', 'blog') ORDER BY id")).toEqual([{ id: "blog", rank: null }, { id: "shop", rank: 1 }]);
    const listed = (await h.request("/api/projects")).body as { id: string; rank: number | null }[];
    expect(listed.find((project) => project.id === "shop")?.rank).toBe(1);
  });
});
