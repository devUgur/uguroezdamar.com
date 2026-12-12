import { createHash } from "node:crypto";
import { vi } from "vitest";

/** A small repository as GitHub's REST API shows it. */
export function fakeGithub(repo: string) {
  const sha = (name: string) => createHash("sha1").update(name).digest("hex");
  const commits = new Map<string, { sha: string; parents: string[]; message: string; at: number; email: string; login: string }>();
  const branches = new Map<string, string>();
  const pullCommits = new Map<number, string[]>();
  const suites = new Map<string, { status: string; conclusion: string | null; latest_check_runs_count?: number }[]>();
  const runs = new Map<string, { name: string; status: string; conclusion: string | null; app?: { id: number } }[]>();
  const statuses = new Map<string, { context: string; state: string }[]>();
  /** A branch's classic protection and its active rulesets, as /branches/{b} and /rules/branches/{b} return them. */
  const protection = new Map<string, unknown>();
  const rulesets = new Map<string, unknown[]>();
  /** Changed files of a commit, as GET /repos/{r}/commits/{sha} lists them. */
  const files = new Map<string, { filename: string; status: string; additions: number; deletions: number; patch?: string; previous_filename?: string }[]>();
  /** Deployments, newest last as they were created, with their statuses newest first (ADR 0063). */
  const deployments: { id: number; sha: string; ref: string; environment: string; payload?: unknown; creator: { login: string }; created_at: string }[] = [];
  const deploymentStatuses = new Map<number, { state: string; environment_url?: string; log_url?: string; target_url?: string; created_at: string }[]>();
  /** Files written by a commit, by "<path>@<sha>" (null: deleted), as GET /repos/{r}/contents/{path}?ref= reads them. */
  const contents = new Map<string, string | null>();
  let clock = Date.parse("2026-11-01T10:00:00Z");
  const calls: string[] = [];
  /** Paths containing one of these answer 502, as GitHub does when it has trouble. */
  const failing = new Set<string>();
  /** Paths containing one of these answer 403 for good, as GitHub does for a feature the owner's plan lacks. */
  const refused = new Set<string>();
  function commit(name: string, message: string, parents: string[] = []) {
    return put(sha(name), message, parents);
  }
  /** A commit with a given SHA, as a recorded delivery names it. */
  function put(id: string, message: string, parents: string[] = []) {
    clock += 60_000;
    commits.set(id, { sha: id, parents, message, at: clock, email: "ugur@example.com", login: "devUgur" });
    return id;
  }
  const asApi = (id: string) => {
    const entry = commits.get(id)!;
    const date = new Date(entry.at).toISOString();
    return { sha: id, parents: entry.parents.map((parent) => ({ sha: parent })), commit: { message: entry.message, author: { name: "Ugur", email: entry.email, date }, committer: { name: "Ugur", email: entry.email, date } }, author: { login: entry.login }, committer: { login: entry.login } };
  };
  const reachable = (head: string) => {
    const seen = new Set<string>();
    const stack = [head];
    while (stack.length) {
      const next = stack.pop()!;
      if (seen.has(next) || !commits.has(next)) continue;
      seen.add(next);
      stack.push(...commits.get(next)!.parents);
    }
    return [...seen].sort((a, b) => commits.get(b)!.at - commits.get(a)!.at);
  };
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(url.pathname + url.search);
    if ([...failing].some((part) => url.pathname.includes(part))) return new Response(JSON.stringify({ message: "Server Error" }), { status: 502 });
    if ([...refused].some((part) => url.pathname.includes(part))) return new Response(JSON.stringify({ message: "Upgrade to GitHub Pro or make this repository public to enable this feature." }), { status: 403, headers: { "x-ratelimit-remaining": "4990" } });
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    const base = `/repos/${repo}`;
    if (url.pathname === `${base}/commits`) {
      const head = branches.get(url.searchParams.get("sha") ?? "") ?? url.searchParams.get("sha") ?? "";
      const per = Number(url.searchParams.get("per_page") ?? 30);
      const page = Number(url.searchParams.get("page") ?? 1);
      return json(reachable(head).slice((page - 1) * per, page * per).map(asApi));
    }
    if (url.pathname === `${base}/branches`) return json([...branches].map(([name, head]) => ({ name, commit: { sha: head } })));
    const pull = /\/pulls\/(\d+)\/commits$/.exec(url.pathname);
    if (pull) {
      const per = Number(url.searchParams.get("per_page") ?? 30);
      const page = Number(url.searchParams.get("page") ?? 1);
      // GitHub lists at most 250 commits of a pull request.
      return json((pullCommits.get(Number(pull[1])) ?? []).slice(0, 250).slice((page - 1) * per, page * per).map(asApi));
    }
    const checks = /\/commits\/([0-9a-f]{40})\/check-suites$/.exec(url.pathname);
    if (checks) return json({ check_suites: suites.get(checks[1] ?? "") ?? [] });
    const checkRuns = /\/commits\/([0-9a-f]{40})\/check-runs$/.exec(url.pathname);
    if (checkRuns) return json({ check_runs: runs.get(checkRuns[1] ?? "") ?? [] });
    const status = /\/commits\/([0-9a-f]{40})\/status$/.exec(url.pathname);
    if (status) return json({ statuses: statuses.get(status[1] ?? "") ?? [] });
    const branch = new RegExp(`^${base}/branches/(.+)$`).exec(url.pathname);
    if (branch) {
      const name = decodeURIComponent(branch[1] ?? "");
      return branches.has(name) ? json({ name, commit: { sha: branches.get(name) }, protection: protection.get(name) ?? { enabled: false, required_status_checks: { checks: [], contexts: [] } } }) : json({ message: "Branch not found" }, 404);
    }
    const single = new RegExp(`^${base}/commits/([0-9a-f]{40})$`).exec(url.pathname);
    if (single) {
      const id = single[1] ?? "";
      if (!commits.has(id)) return json({ message: "No commit found" }, 404);
      const list = files.get(id) ?? [];
      const additions = list.reduce((sum, file) => sum + file.additions, 0);
      const deletions = list.reduce((sum, file) => sum + file.deletions, 0);
      return json({ ...asApi(id), html_url: `https://github.com/${repo}/commit/${id}`, stats: { additions, deletions, total: additions + deletions }, files: list });
    }
    if (url.pathname === `${base}/deployments`) return json([...deployments].reverse().slice(0, Number(url.searchParams.get("per_page") ?? 30)));
    const rest = url.pathname.startsWith(`${base}/`) ? url.pathname.slice(base.length) : "";
    const deploymentStatus = /^\/deployments\/(\d+)\/statuses$/.exec(rest);
    if (deploymentStatus) return json((deploymentStatuses.get(Number(deploymentStatus[1])) ?? []).slice(0, Number(url.searchParams.get("per_page") ?? 30)));
    const compare = /^\/compare\/([0-9a-f]{40})\.\.\.([0-9a-f]{40})$/.exec(rest);
    if (compare) {
      const before = new Set(reachable(compare[1] ?? ""));
      const ahead = reachable(compare[2] ?? "").filter((id) => !before.has(id)).reverse();
      const behind = [...before].some((id) => !reachable(compare[2] ?? "").includes(id));
      const per = Number(url.searchParams.get("per_page") ?? 250);
      const page = Number(url.searchParams.get("page") ?? 1);
      const status = ahead.length ? (behind ? "diverged" : "ahead") : behind ? "behind" : "identical";
      return json({ status, ahead_by: ahead.length, commits: ahead.slice((page - 1) * per, page * per).map(asApi) });
    }
    const content = /^\/contents\/(.+)$/.exec(rest);
    if (content) {
      // A file as of a branch or commit: the newest commit behind it that wrote it (null: deleted).
      const ref = url.searchParams.get("ref") ?? "main";
      const path = decodeURIComponent(content[1] ?? "");
      const writer = reachable(branches.get(ref) ?? ref).find((id) => contents.has(`${path}@${id}`));
      const text = writer ? contents.get(`${path}@${writer}`) : null;
      // GitHub breaks the Base64 into lines of 60 characters.
      return typeof text === "string" ? json({ type: "file", encoding: "base64", content: Buffer.from(text).toString("base64").replace(/(.{60})/g, "$1\n") }) : json({ message: "Not Found" }, 404);
    }
    const rules = new RegExp(`^${base}/rules/branches/(.+)$`).exec(url.pathname);
    if (rules) return json(rulesets.get(decodeURIComponent(rules[1] ?? "")) ?? []);
    return json({ message: "Not Found" }, 404);
  }));
  return { sha, commit, put, branches, pullCommits, suites, runs, statuses, protection, rulesets, files, calls, failing, refused, asApi, deployments, deploymentStatuses, contents };
}
