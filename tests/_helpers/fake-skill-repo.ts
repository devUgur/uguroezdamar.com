import { createHash } from "node:crypto";
import { vi } from "vitest";

/**
 * Public GitHub repositories with skills, as the REST API and raw.githubusercontent.com show them (ADR 0068, O7a):
 * repository, commit of a branch, recursive tree and file contents at a commit. Every call is recorded.
 */
export interface FakeRepo {
  files: Record<string, string>;
  private?: boolean;
  defaultBranch?: string;
  license?: string | null;
}

const sha = (text: string) => createHash("sha1").update(text).digest("hex");

function treeOf(files: Record<string, string>) {
  const dirs = new Set<string>();
  for (const path of Object.keys(files)) {
    const parts = path.split("/");
    for (let index = 1; index < parts.length; index += 1) dirs.add(parts.slice(0, index).join("/"));
  }
  const blobs = Object.entries(files).map(([path, content]) => ({ path, type: "blob", sha: sha(`blob:${content}`), size: Buffer.byteLength(content) }));
  // A directory's SHA follows from what is in it, as in Git: same content, same tree SHA.
  const trees = [...dirs].map((dir) => ({ path: dir, type: "tree", sha: sha(`tree:${blobs.filter((blob) => blob.path.startsWith(`${dir}/`)).map((blob) => `${blob.path.slice(dir.length + 1)}=${blob.sha}`).join(",")}`) }));
  const root = sha(`root:${blobs.map((blob) => `${blob.path}=${blob.sha}`).join(",")}`);
  return { root, entries: [...trees, ...blobs].sort((a, b) => (a.path < b.path ? -1 : 1)) };
}

export function fakeSkillRepos(repos: Record<string, FakeRepo>) {
  const calls: string[] = [];
  const state = new Map(Object.entries(repos).map(([name, repo]) => [name.toLowerCase(), { ...repo, commits: new Map<string, Record<string, string>>() }]));
  const commitOf = (name: string) => {
    const repo = state.get(name)!;
    const id = sha(`commit:${name}:${treeOf(repo.files).root}`);
    repo.commits.set(id, { ...repo.files });
    return id;
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      calls.push(`${url.hostname}${url.pathname}${url.search}`);
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      if (url.hostname === "raw.githubusercontent.com") {
        const [owner, repo, commit, ...path] = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        const content = state.get(`${owner}/${repo}`.toLowerCase())?.commits.get(commit ?? "")?.[path.join("/")];
        return content === undefined ? new Response("404: Not Found", { status: 404 }) : new Response(content);
      }
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      const name = `${parts[1]}/${parts[2]}`.toLowerCase();
      const repo = state.get(name);
      if (parts[0] !== "repos" || !repo) return json({ message: "Not Found" }, 404);
      if (parts.length === 3) return json({ private: Boolean(repo.private), default_branch: repo.defaultBranch ?? "main", license: repo.license === null ? null : { spdx_id: repo.license ?? "MIT" } });
      if (parts[3] === "commits") {
        const ref = parts[4] ?? "";
        const id = ref === (repo.defaultBranch ?? "main") ? commitOf(name) : repo.commits.has(ref) ? ref : null;
        if (!id) return json({ message: "No commit found" }, 404);
        return json({ sha: id, commit: { tree: { sha: treeOf(repo.commits.get(id)!).root } } });
      }
      if (parts[3] === "git" && parts[4] === "trees") {
        const files = [...repo.commits.values()].find((files) => treeOf(files).root === parts[5]);
        if (!files) return json({ message: "Not Found" }, 404);
        const tree = treeOf(files);
        return json({ sha: tree.root, tree: tree.entries, truncated: false });
      }
      return json({ message: "Not Found" }, 404);
    }),
  );
  return {
    calls,
    /** A push: the branch points to new content from now on; earlier commits stay readable. */
    push(name: string, files: Record<string, string>) {
      state.get(name.toLowerCase())!.files = files;
    },
  };
}
