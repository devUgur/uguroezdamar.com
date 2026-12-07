import type { TreeEntry } from "./types";

/** A folder of the tree with what lies directly in it, folders first. */
export interface TreeNode {
  name: string;
  path: string;
  type: TreeEntry["type"];
  size: number | null;
  children: TreeNode[];
}

const byKind = (a: TreeNode, b: TreeNode) => (a.type === "tree") === (b.type === "tree") ? a.name.localeCompare(b.name, "de", { numeric: true, sensitivity: "base" }) : a.type === "tree" ? -1 : 1;

/** GitHub's flat, recursive list as nested folders. */
export function buildTree(entries: TreeEntry[]): TreeNode[] {
  const root: TreeNode = { name: "", path: "", type: "tree", size: null, children: [] };
  const folders = new Map<string, TreeNode>([["", root]]);
  const folder = (path: string): TreeNode => {
    const known = folders.get(path);
    if (known) return known;
    const cut = path.lastIndexOf("/");
    const node: TreeNode = { name: path.slice(cut + 1), path, type: "tree", size: null, children: [] };
    folder(cut < 0 ? "" : path.slice(0, cut)).children.push(node);
    folders.set(path, node);
    return node;
  };
  for (const entry of entries) {
    if (entry.type === "tree") {
      folder(entry.path);
      continue;
    }
    const cut = entry.path.lastIndexOf("/");
    folder(cut < 0 ? "" : entry.path.slice(0, cut)).children.push({ name: entry.path.slice(cut + 1), path: entry.path, type: entry.type, size: entry.size, children: [] });
  }
  const sort = (node: TreeNode) => {
    node.children.sort(byKind);
    node.children.forEach(sort);
  };
  sort(root);
  return root.children;
}

/** Whether `path` names a folder ("" is the root). */
export function isFolder(entries: TreeEntry[], path: string): boolean {
  return path === "" || entries.some((entry) => entry.type === "tree" && entry.path === path);
}

/** What lies directly in the folder at `path`. */
export function childrenOf(entries: TreeEntry[], path: string): TreeEntry[] {
  const prefix = path ? `${path}/` : "";
  return entries.filter((entry) => entry.path.startsWith(prefix) && !entry.path.slice(prefix.length).includes("/") && entry.path !== path);
}

/** The README of a folder, as GitHub shows it below the files. */
export function readmeOf(entries: TreeEntry[], path: string): string | null {
  const readme = childrenOf(entries, path).find((entry) => entry.type === "blob" && /^readme(\.(md|markdown|txt|rst))?$/i.test(entry.path.split("/").at(-1) ?? ""));
  return readme?.path ?? null;
}

/** The folders on the way to `path`, each with its own path: "a/b/c" → a, a/b, a/b/c. */
export function crumbs(path: string): { name: string; path: string }[] {
  const parts = path.split("/").filter(Boolean);
  return parts.map((name, index) => ({ name, path: parts.slice(0, index + 1).join("/") }));
}

/** Bytes in the owner's words. */
export function sizeOf(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

/** The link of a place in the code view: every view is an address that can be shared. */
export function codeHref(projectId: string, location: { repo: string; ref: string; path?: string }): string {
  const query = new URLSearchParams({ repo: location.repo, ref: location.ref });
  if (location.path) query.set("path", location.path);
  return `/settings/projects/${projectId}/code?${query}`;
}

/** The link of a comparison of two states. */
export function compareHref(projectId: string, repo: string, base: string, head: string): string {
  return `/settings/projects/${projectId}/code/compare?${new URLSearchParams({ repo, base, head })}`;
}
