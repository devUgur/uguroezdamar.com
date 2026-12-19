import { PROJECT_ID } from "./action";

/**
 * The scope of the office (structure plan 3.5): the firm, or one project, named in the address as `?project=<id>`. It
 * holds everywhere: in the office, on the board, in the chats and on every page of the settings. A page that shows the
 * whole firm says so; one that shows a project names it and leads to its file with one click.
 */
export const SCOPE_PARAM = "project";

type Query = Record<string, string | string[] | undefined>;

/** The project the address names, or null for the firm; an id that cannot be one reads as the firm. */
export function scopeOf(query: Query | URLSearchParams | null | undefined): string | null {
  if (!query) return null;
  const raw = query instanceof URLSearchParams ? query.get(SCOPE_PARAM) : query[SCOPE_PARAM];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && PROJECT_ID.test(value) ? value : null;
}

/** The same address inside of a project, or for the firm when there is none. Keeps what else the address says. */
export function withScope(href: string, projectId: string | null | undefined): string {
  const [rest = "", hash] = href.split("#", 2);
  const [path = "", search = ""] = rest.split("?", 2);
  const query = new URLSearchParams(search);
  if (projectId) query.set(SCOPE_PARAM, projectId);
  else query.delete(SCOPE_PARAM);
  const text = query.toString();
  return `${path}${text ? `?${text}` : ""}${hash ? `#${hash}` : ""}`;
}

/** The file of a project: the one page that says everything about it (`tab` names a part of it). */
export function projectFile(projectId: string, tab?: string): string {
  return `/settings/projects/${encodeURIComponent(projectId)}${tab ? `?tab=${tab}` : ""}`;
}

/** Under /settings/projects this is the project factory, not a project; the API gives no project this id (S7). */
const FACTORY = "new";

/** The project a page of the settings belongs to by its path (the project's own file), if any. */
export function projectOfPath(pathname: string): string | null {
  const match = /^\/settings\/projects\/([^/]+)/.exec(pathname);
  const id = match?.[1] ? decodeURIComponent(match[1]) : null;
  return id && id !== FACTORY && PROJECT_ID.test(id) ? id : null;
}

/** The project an address of the settings names: by its path (a project's file) or by `?project=`. */
export function scopeInAddress(pathname: string, query: URLSearchParams): string | null {
  return projectOfPath(pathname) ?? scopeOf(query);
}

/**
 * Where the settings belong for a scope: the same page inside of it. A project's file follows to the file of the other
 * project (the same part of it), or to the list of projects for the firm.
 */
export function settingsFor(pathname: string, search: string, scope: string | null): string {
  const own = projectOfPath(pathname);
  if (!own) return withScope(search ? `${pathname}?${search}` : pathname, scope);
  if (own === scope) return search ? `${pathname}?${search}` : pathname;
  if (!scope) return "/settings/projects";
  const rest = pathname.slice(`/settings/projects/${encodeURIComponent(own)}`.length);
  // What a page of the other project was filtered by does not carry over; which part of the file was open does.
  const tab = rest ? null : new URLSearchParams(search).get("tab");
  return `/settings/projects/${encodeURIComponent(scope)}${rest}${tab ? `?tab=${encodeURIComponent(tab)}` : ""}`;
}

type ScopeHandler = (projectId: string | null) => void;
const handlers = new Set<ScopeHandler>();

/** The office listens here: it owns the scope, also while the settings lie over it (features do not import each other). */
export function onScopeRequest(handler: ScopeHandler): () => void {
  handlers.add(handler);
  return () => {
    handlers.delete(handler);
  };
}

/** Asks the office to change the scope; false when no office listens, then the address alone has to carry it. */
export function requestScope(projectId: string | null): boolean {
  for (const handler of handlers) handler(projectId);
  return handlers.size > 0;
}
