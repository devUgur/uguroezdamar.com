import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeText, presentBlob } from "../apps/api/src/trace/browse.ts";
import { buildTree, childrenOf, codeHref, crumbs, isFolder, readmeOf } from "../apps/office/src/features/history/tree.ts";
import { apiHarness } from "./_helpers/api-env.ts";

const REPO = "devUgur/uguroezdamar.com";
const OTHER = "devUgur/mobile-app";
const HEAD = "a".repeat(40);
const PARENT = "b".repeat(40);

afterEach(() => vi.unstubAllGlobals());

const base64 = (text: string) => Buffer.from(text).toString("base64");

/** GitHub as far as the code view asks it; every call is counted, so a cached answer is seen. */
function github() {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      calls.push(url.pathname + url.search);
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      const path = decodeURIComponent(url.pathname);
      if (path === `/repos/${REPO}/commits/main`) return json({ sha: HEAD });
      if (path === `/repos/${REPO}/git/trees/${HEAD}`) {
        return json({
          tree: [
            { path: "README.md", type: "blob", size: 12 },
            { path: "src", type: "tree" },
            { path: "src/index.ts", type: "blob", size: 20 },
            { path: "logo.png", type: "blob", size: 4 },
          ],
          truncated: false,
        });
      }
      if (path === `/repos/${REPO}/contents/src/index.ts`) return json({ type: "file", path: "src/index.ts", sha: "f1", size: 20, encoding: "base64", content: base64("export const a = 1;\n"), html_url: "https://github.com/x" });
      if (path === `/repos/${REPO}/commits` && url.searchParams.get("path") === "src/index.ts") {
        return json([{ sha: HEAD, html_url: "u", parents: [{ sha: PARENT }], author: { login: "ugurdev" }, commit: { message: "API: Start\n\nMehr dazu", author: { name: "Ugur", date: "2026-12-07T10:00:00Z" } } }]);
      }
      if (path === `/repos/${REPO}/compare/main...dev`) {
        return json({
          status: "ahead",
          ahead_by: 1,
          behind_by: 0,
          total_commits: 1,
          html_url: "c",
          commits: [{ sha: HEAD, parents: [{ sha: PARENT }], commit: { message: "Neu", author: { name: "Ugur", date: "2026-12-07T10:00:00Z" } } }],
          files: [{ filename: "src/index.ts", status: "modified", additions: 1, deletions: 0, patch: "@@ -1 +1,2 @@\n a\n+b" }],
        });
      }
      if (path === `/repos/${OTHER}/branches`) return json([{ name: "main", commit: { sha: HEAD }, protected: true }]);
      return json({ message: "Not Found" }, 404);
    }),
  );
  return calls;
}

async function setup() {
  const h = apiHarness({ AGENT_GITHUB_TOKEN: "token" });
  await h.db.prepare("UPDATE projects SET repo = ?, default_branch = 'main' WHERE id = 'uguroezdamar'").bind(REPO).run();
  await h.db.prepare("DELETE FROM project_repositories WHERE project_id = 'uguroezdamar'").run();
  for (const [repo, primary] of [[REPO, 1], [OTHER, 0]] as const) {
    await h.db
      .prepare("INSERT INTO project_repositories (id, tenant_id, project_id, repo, is_primary, default_branch) VALUES (?, 'owner', 'uguroezdamar', ?, ?, 'main')")
      .bind(crypto.randomUUID(), repo, primary)
      .run();
  }
  return h;
}

describe("the code of a project's repositories (live from GitHub)", () => {
  it("names the project's repositories, primary first, and reads any of them", async () => {
    const h = await setup();
    github();
    const repos = (await h.request("/api/projects/uguroezdamar/git/repos")).body as { repositories: { repo: string; primary: boolean }[] };
    expect(repos.repositories.map((entry) => [entry.repo, entry.primary])).toEqual([[REPO, true], [OTHER, false]]);
    const branches = (await h.request(`/api/projects/uguroezdamar/git/branches?repo=${encodeURIComponent(OTHER)}`)).body as { branches: { name: string; protected: boolean }[] };
    expect(branches.branches).toEqual([{ name: "main", sha: HEAD, protected: true }]);
    // A repository of another project, or of nobody, is not read.
    const foreign = await h.request(`/api/projects/uguroezdamar/git/tree?repo=${encodeURIComponent("someone/else")}`);
    expect(foreign.status).toBe(404);
  });

  it("reads a branch's tree at its commit, once a minute", async () => {
    const h = await setup();
    const calls = github();
    const tree = (await h.request("/api/projects/uguroezdamar/git/tree?ref=main")).body as { sha: string; entries: { path: string }[]; truncated: boolean };
    expect(tree.sha).toBe(HEAD);
    expect(tree.entries.map((entry) => entry.path)).toEqual(["README.md", "src", "src/index.ts", "logo.png"]);
    await h.request("/api/projects/uguroezdamar/git/tree?ref=main");
    expect(calls.filter((call) => call.includes("/git/trees/"))).toHaveLength(1);
  });

  it("shows a file's text, its history, and the changes between two branches", async () => {
    const h = await setup();
    github();
    const blob = (await h.request(`/api/projects/uguroezdamar/git/blob?ref=${HEAD}&path=src/index.ts`)).body as { text: string };
    expect(blob.text).toBe("export const a = 1;\n");
    const history = (await h.request("/api/projects/uguroezdamar/git/history?ref=main&path=src/index.ts")).body as { commits: { subject: string; body: string; login: string; parents: string[] }[] };
    expect(history.commits[0]).toMatchObject({ subject: "API: Start", body: "Mehr dazu", login: "ugurdev", parents: [PARENT] });
    const compare = (await h.request("/api/projects/uguroezdamar/git/compare?base=main&head=dev")).body as { ahead: number; files: { path: string; patch: string }[] };
    expect(compare.ahead).toBe(1);
    expect(compare.files[0]).toMatchObject({ path: "src/index.ts", patch: "@@ -1 +1,2 @@\n a\n+b" });
  });

  it("refuses paths and refs that climb out or are not Git's", async () => {
    const h = await setup();
    github();
    expect((await h.request("/api/projects/uguroezdamar/git/blob?ref=main&path=../secret")).status).toBe(400);
    expect((await h.request("/api/projects/uguroezdamar/git/tree?ref=main..dev")).status).toBe(400);
    expect((await h.request("/api/projects/uguroezdamar/git/compare?base=main")).status).toBe(400);
    expect((await h.request("/api/projects/uguroezdamar/git/tree?ref=gibts-nicht")).status).toBe(404);
  });
});

describe("a file as the office shows it", () => {
  it("tells text from binary", () => {
    expect(decodeText(new TextEncoder().encode("Grüße"))).toBe("Grüße");
    expect(decodeText(new Uint8Array([0x89, 0x50, 0x00, 0x47]))).toBeNull();
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0xfd]))).toBeNull();
  });

  it("shows an image, says why a large file is not shown, and names a link's target", () => {
    const file = { type: "file", path: "logo.png", sha: "s", size: 4, encoding: "base64", content: base64("PNG!") };
    expect(presentBlob(file).image).toBe(`data:image/png;base64,${base64("PNG!")}`);
    expect(presentBlob({ ...file, path: "big.json", size: 5_000_000, encoding: "none", content: "" }).note).toContain("Zu groß");
    expect(presentBlob({ type: "symlink", path: "l", sha: "s", size: 1, target: "src/index.ts" }).note).toBe("Verweis auf src/index.ts");
  });
});

describe("the tree in the office", () => {
  const entries = [
    { path: "zeta.md", type: "blob" as const, size: 1 },
    { path: "src", type: "tree" as const, size: null },
    { path: "src/b.ts", type: "blob" as const, size: 1 },
    { path: "src/a.ts", type: "blob" as const, size: 1 },
    { path: "docs", type: "tree" as const, size: null },
    { path: "docs/README.md", type: "blob" as const, size: 1 },
  ];

  it("nests folders, folders first and names in order", () => {
    const tree = buildTree(entries);
    expect(tree.map((node) => node.name)).toEqual(["docs", "src", "zeta.md"]);
    expect(tree[1]?.children.map((node) => node.name)).toEqual(["a.ts", "b.ts"]);
  });

  it("knows folders, their children, their README and the way to a file", () => {
    expect(isFolder(entries, "")).toBe(true);
    expect(isFolder(entries, "src")).toBe(true);
    expect(isFolder(entries, "src/a.ts")).toBe(false);
    expect(childrenOf(entries, "src").map((entry) => entry.path).sort()).toEqual(["src/a.ts", "src/b.ts"]);
    expect(readmeOf(entries, "docs")).toBe("docs/README.md");
    expect(readmeOf(entries, "src")).toBeNull();
    expect(crumbs("src/a.ts")).toEqual([{ name: "src", path: "src" }, { name: "a.ts", path: "src/a.ts" }]);
    expect(codeHref("p", { repo: "o/r", ref: "dev", path: "src/a.ts" })).toBe("/settings/projects/p/code?repo=o%2Fr&ref=dev&path=src%2Fa.ts");
  });
});
