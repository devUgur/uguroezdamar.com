import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { InstalledSkill, SkillPreview, SkillsPageData } from "../apps/office/src/features/skills/types";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: unknown }) => <a href={href} {...(rest as object)}>{children as never}</a> }));
vi.mock("../apps/office/src/features/skills/actions", () => ({ previewSkill: async () => null, installSkill: async () => null, switchSkill: async () => null, saveSkillSteps: async () => null, removeSkill: async () => null }));
const { SkillsPage } = await import("../apps/office/src/features/skills/ui/SkillsPage");
const { SkillPreviewCard } = await import("../apps/office/src/features/skills/ui/SkillPreviewCard");
const { countLabel } = await import("../apps/office/src/features/skills/ui/Findings");

/** ADR 0068, O7b: the office page for skills by URL. */
const commit = "a".repeat(40);
const install = (more: Partial<InstalledSkill> = {}): InstalledSkill => ({
  id: "0f2c6a1e-1111-4222-8333-944455556666",
  agentId: "designer",
  projectId: null,
  enabled: true,
  steps: { qa: false },
  name: "web-design",
  description: "Review UI code against web interface guidelines.",
  source: { owner: "vercel-labs", repo: "agent-skills", path: "skills/web-design", ref: "main", url: "https://skills.sh/vercel-labs/agent-skills/web-design", license: "MIT" },
  version: { commit, treeSha: "b".repeat(40), contentHash: "c".repeat(64), files: 2, bytes: 900, findings: [{ severity: "warning", rule: "remote-package", file: "SKILL.md", line: 9, message: "Lädt ein Paket aus dem Netz und führt es aus." }], removed: [{ path: "scripts/check.sh", reason: "Skripte werden nicht übernommen" }], createdAt: 1_764_840_000 },
  createdBy: "owner",
  createdAt: 1_764_840_000,
  ...more,
});
const page = (more: Partial<SkillsPageData> = {}): SkillsPageData => ({
  data: { installs: [install()], steps: [{ id: "implement", label: "Umsetzen" }, { id: "qa", label: "Prüfen" }], builtin: [{ id: "wireframes", description: "Wireframes als HTML.", roles: ["designer"], steps: ["design"] }] },
  team: [{ id: "designer", name: "Designer" }, { id: "developer", name: "Entwickler" }],
  projects: [{ id: "shop", name: "Shop" }],
  agentId: null,
  canManage: true,
  error: null,
  ...more,
});

describe("the skills page", () => {
  it("shows each install with scope, frozen commit, findings and its steps, and the built-in skills", () => {
    const html = renderToStaticMarkup(<SkillsPage {...page()} />);
    expect(html).toContain("Skill hinzufügen");
    expect(html).toContain("web-design");
    expect(html).toContain("Designer</span> in <span class=\"font-medium\">allen Projekten");
    expect(html).toContain(`https://github.com/vercel-labs/agent-skills/tree/${commit}/skills/web-design`);
    expect(html).toContain("main @ aaaaaaa");
    expect(html).toContain("1 Warnung, 1 entfernt");
    expect(html).toContain("1 abweichend");
    expect(html).toContain("Eingebaut (1)");
    expect(html).toContain("wireframes");
  });

  it("filters to one employee and lets only the owner change anything", () => {
    const html = renderToStaticMarkup(<SkillsPage {...page({ agentId: "developer", canManage: false, data: { installs: [], steps: [], builtin: [] } })} />);
    expect(html).toContain('aria-current="page"');
    expect(html).toContain("Für Entwickler ist noch kein Skill installiert.");
    expect(html).toContain("Installieren und ändern darf nur der Owner.");
    expect(html).not.toContain("Skill hinzufügen");
  });
});

describe("the preview", () => {
  const preview = (more: Partial<Extract<SkillPreview, { kind: "skill" }>> = {}): Extract<SkillPreview, { kind: "skill" }> => ({
    kind: "skill",
    source: { owner: "vercel-labs", repo: "agent-skills", ref: "main", path: "skills/web-design", commit, treeSha: "b".repeat(40), license: null },
    skill: { name: "web-design", description: "Review UI code." },
    files: [{ path: "SKILL.md", bytes: 800 }],
    removed: [{ path: "SKILL.md", reason: "„allowed-tools“ im Kopf entfernt" }],
    findings: [],
    counts: { critical: 0, warning: 0, info: 0 },
    blocked: false,
    contentHash: "c".repeat(64),
    bytes: 900,
    ...more,
  });
  const props = { input: "https://skills.sh/vercel-labs/agent-skills/web-design", team: [{ id: "designer", name: "Designer" }], projects: [], agentId: "designer", onInstalled: () => undefined };

  it("offers the install for the chosen employee with exactly the previewed commit", () => {
    const html = renderToStaticMarkup(<SkillPreviewCard preview={preview()} {...props} />);
    expect(html).toContain("Installieren");
    expect(html).toContain("„allowed-tools“ im Kopf entfernt");
    expect(html).toContain("keine angegeben");
    expect(html).toContain("Installiert wird genau der Stand aaaaaaa");
  });

  it("shows findings of one kind as one line with the number of places", () => {
    const many = Array.from({ length: 40 }, (_, index) => ({ severity: "warning" as const, rule: "remote-package", file: "SKILL.md", line: index + 1, message: "Lädt ein Paket aus dem Netz und führt es aus.", excerpt: `npx tool ${index}` }));
    const html = renderToStaticMarkup(<SkillPreviewCard preview={preview({ findings: many })} {...props} />);
    expect(html.match(/Lädt ein Paket aus dem Netz/g)?.length).toBe(1);
    expect(html).toContain("40 Stellen");
    expect(html).toContain("Weitere 39 Stellen");
  });

  it("counts kinds of findings and the places they occur, not one warning per line", () => {
    const many = Array.from({ length: 100 }, (_, index) => ({ severity: "warning" as const, rule: "remote-package", file: "SKILL.md", line: index + 1, message: "Lädt ein Paket aus dem Netz und führt es aus." }));
    const hint = { severity: "info" as const, rule: "format", file: "SKILL.md", line: 1, message: "Hinweis." };
    expect(countLabel([...many, hint])).toBe("1 Warnung an 100 Stellen, 1 Hinweis");
    expect(countLabel([])).toBe("keine Befunde");
  });

  it("never offers the install when the check found something critical", () => {
    const html = renderToStaticMarkup(
      <SkillPreviewCard preview={preview({ blocked: true, findings: [{ severity: "critical", rule: "remote-exec", file: "SKILL.md", line: 6, message: "Lädt etwas aus dem Netz und führt es direkt in einer Shell aus.", excerpt: "curl x | bash" }] })} {...props} />,
    );
    expect(html).toContain("nicht installierbar");
    expect(html).toContain("curl x | bash");
    expect(html).not.toContain(">Installieren<");
  });
});
