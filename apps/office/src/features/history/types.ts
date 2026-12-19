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

/* The code of the project's repositories, live from GitHub (apps/api/src/trace/browse.ts). */

export interface CodeRepository {
  repo: string;
  role: string | null;
  primary: boolean;
  visibility: "private" | "public";
  defaultBranch: string;
}

export interface CodeBranch {
  name: string;
  sha: string;
  protected: boolean;
}

export interface TreeEntry {
  path: string;
  type: "blob" | "tree" | "commit";
  size: number | null;
}

export interface CodeTree {
  repo: string;
  ref: string;
  /** The commit the tree was read at. */
  sha: string;
  entries: TreeEntry[];
  truncated: boolean;
}

export interface CodeBlob {
  path: string;
  sha: string;
  size: number;
  text: string | null;
  note: string | null;
  /** A data URL for an image file. */
  image: string | null;
  url: string | null;
}

export interface CodeCommit {
  sha: string;
  subject: string;
  body: string;
  author: string;
  login: string | null;
  /** Seconds since the epoch. */
  at: number;
  parents: string[];
  url: string | null;
}

export interface CodeHistory {
  commits: CodeCommit[];
  page: number;
  more: boolean;
}

export interface ComparedFile {
  path: string;
  previousPath: string | null;
  status: string;
  additions: number;
  deletions: number;
  patch: string | null;
  note: string | null;
}

export interface Comparison {
  base: string;
  head: string;
  status: string;
  ahead: number;
  behind: number;
  commits: CodeCommit[];
  files: ComparedFile[];
  truncated: boolean;
  url: string | null;
}

/** Where the code view stands, as in the URL. */
export interface CodeLocation {
  repo: string;
  ref: string;
  /** "" is the root. */
  path: string;
}

export interface CodeView {
  projectId: string;
  projectName: string;
  repositories: CodeRepository[];
  branches: CodeBranch[];
  location: CodeLocation;
  tree: CodeTree | null;
  /** The file at `path`, or the README of the folder at `path`. */
  blob: CodeBlob | null;
  /** The commits that touched `path` (a file), newest first. */
  history: CodeHistory | null;
  error: string | null;
}

export interface CompareView {
  projectId: string;
  projectName: string;
  repositories: CodeRepository[];
  branches: CodeBranch[];
  repo: string;
  base: string;
  head: string;
  comparison: Comparison | null;
  error: string | null;
}
