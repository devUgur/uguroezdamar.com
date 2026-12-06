/** The Git mirror as the agent API returns it (apps/api/src/trace/log.ts, commit.ts; ADR 0062). */

export interface CommitTicket {
  id: string;
  /** UGR-42; null for a ticket without a project key. */
  key: string | null;
  title: string;
  status: string;
  action: "ref" | "close";
  source: string;
}

export interface HistoryCommit {
  sha: string;
  parents: string[] | null;
  subject: string;
  body: string | null;
  authorName: string | null;
  authorLogin: string | null;
  coAuthors: string[];
  authoredAt: number | null;
  /** Seconds since the epoch. */
  committedAt: number;
  ci: { state: string; url: string | null } | null;
  refs: { kind: string; name: string }[];
  tickets: CommitTicket[];
}

export interface LogPage {
  commits: HistoryCommit[];
  /** Cursor of the next page; null at the end. */
  next: string | null;
}

export interface RefsView {
  repo: string | null;
  defaultBranch: string;
  /** dev for dev-first projects: a merge there finishes a ticket. */
  integration: string;
  refs: { kind: string; name: string; sha: string; updatedAt: number }[];
  pullRequests: { number: number; title: string; draft: boolean; headRef: string | null; headSha: string | null; baseRef: string | null; url: string | null }[];
  sync: { ref: string; done: boolean; commits: number; error: string | null; updatedAt: number }[];
}

export interface ChangedFile {
  path: string;
  previousPath: string | null;
  status: string;
  additions: number;
  deletions: number;
  hasPatch: boolean;
  note: string | null;
}

export interface CommitDetail {
  commit: HistoryCommit;
  url: string | null;
  pullRequests: { number: number; title: string; state: string; draft: boolean; headRef: string | null; baseRef: string | null; authorLogin: string | null; url: string | null }[];
  files: { additions: number; deletions: number; truncated: boolean; list: ChangedFile[] } | null;
  filesError: string | null;
}

export interface FileDiff {
  path: string;
  patch: string | null;
  note: string | null;
}

/** How the tracing stands (apps/api/src/trace/health.ts, H4); only what the page shows. */
export interface HistoryHealth {
  ok: boolean;
  problems: string[];
  warnings: string[];
  webhook: { lastAt: number | null; lastEvent: string | null };
  closings: { waiting: number; failed: number };
}

/** The filters of the page, as they stand in the URL. */
export interface HistoryFilter {
  q?: string;
  ticket?: string;
  author?: string;
  unlinked?: boolean;
}

export interface HistoryView {
  projectId: string;
  projectName: string;
  filter: HistoryFilter;
  page: LogPage;
  refs: RefsView | null;
  health: HistoryHealth | null;
  /** The commit named in ?sha=, opened on arrival. */
  selected: string | null;
  canManage: boolean;
  error: string | null;
}
