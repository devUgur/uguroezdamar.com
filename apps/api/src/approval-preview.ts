/**
 * What Ugur needs to see to decide an approval without opening the conversation (durchstich-plan.md): for a commit
 * the files with the start of their new content, for a pull request its branch, title and description. Built from
 * the stored arguments; nothing is fetched. Excerpts are short, so the inbox stays light.
 */
export type ApprovalPreview =
  | { kind: "files"; branch: string | null; message: string | null; files: { path: string; delete: boolean; excerpt: string; lines: number }[] }
  | { kind: "pull_request"; branch: string | null; title: string | null; body: string }
  | null;

const EXCERPT_LINES = 40;
const EXCERPT_CHARS = 2_000;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

export function approvalPreview(action: string, details: string | null): { projectId: string | null; repo: string | null; preview: ApprovalPreview } {
  let parsed: { args?: Record<string, unknown>; projectId?: unknown; repo?: unknown } = {};
  try {
    parsed = details ? (JSON.parse(details) as typeof parsed) : {};
  } catch {
    // An unreadable record is shown without a preview; the decision still works.
  }
  const args = parsed.args ?? {};
  const projectId = text(parsed.projectId);
  const repo = text(parsed.repo);
  if (action === "repo_commit_files") {
    const files = (Array.isArray(args.files) ? args.files : []).slice(0, 20).map((entry) => {
      const file = (entry ?? {}) as { path?: unknown; content?: unknown; delete?: unknown; edits?: unknown };
      // A partial change (E17) shows what goes and what comes, one pair per change.
      const edits = typeof file.content !== "string" && Array.isArray(file.edits) ? (file.edits as { old?: unknown; new?: unknown }[]) : [];
      const content = typeof file.content === "string" ? file.content : edits.map((edit) => `− ${typeof edit?.old === "string" ? edit.old : ""}\n+ ${typeof edit?.new === "string" ? edit.new : ""}`).join("\n");
      return {
        path: text(file.path) ?? "(ohne Pfad)",
        delete: file.delete === true,
        lines: content ? content.split("\n").length : 0,
        excerpt: content.split("\n").slice(0, EXCERPT_LINES).join("\n").slice(0, EXCERPT_CHARS),
      };
    });
    return { projectId, repo, preview: { kind: "files", branch: text(args.branch), message: text(args.message), files } };
  }
  if (action === "repo_open_pull_request") {
    return { projectId, repo, preview: { kind: "pull_request", branch: text(args.branch), title: text(args.title), body: (text(args.body) ?? "").slice(0, EXCERPT_CHARS) } };
  }
  return { projectId, repo, preview: null };
}
