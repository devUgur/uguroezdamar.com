"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronRightIcon, FileIcon, FolderIcon, FolderOpenIcon, PackageIcon, SearchIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Input } from "@ugur/ui";
import { buildTree, codeHref, crumbs, type TreeNode } from "../tree";
import type { TreeEntry } from "../types";

interface FileTreeProps {
  projectId: string;
  repo: string;
  /** The branch or commit the links stay in. */
  ref: string;
  entries: TreeEntry[];
  current: string;
}

/** Matches of the search, at most this many: a name is typed to narrow it, not to scroll. */
const FOUND = 200;

/** The repository's folders and files, folded; the way to the open file is unfolded. */
export function FileTree({ projectId, repo, ref, entries, current }: FileTreeProps) {
  const nodes = useMemo(() => buildTree(entries), [entries]);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(crumbs(current).map((crumb) => crumb.path)));
  const [query, setQuery] = useState("");
  useEffect(() => setOpen((before) => new Set([...before, ...crumbs(current).map((crumb) => crumb.path)])), [current]);

  const toggle = (path: string) =>
    setOpen((before) => {
      const next = new Set(before);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  const href = (path: string) => codeHref(projectId, { repo, ref, path });
  const needle = query.trim().toLowerCase();
  const found = needle ? entries.filter((entry) => entry.type === "blob" && entry.path.toLowerCase().includes(needle)).slice(0, FOUND) : [];

  const row = (node: TreeNode) => {
    const folder = node.type === "tree";
    const expanded = folder && open.has(node.path);
    const Icon = node.type === "commit" ? PackageIcon : folder ? (expanded ? FolderOpenIcon : FolderIcon) : FileIcon;
    return (
      <li key={node.path} role="treeitem" aria-expanded={folder ? expanded : undefined} aria-selected={node.path === current}>
        <div className={cn("flex h-7 items-center gap-1 pr-2 pl-1 text-sm hover:bg-muted/60", node.path === current && "bg-muted")}>
          {folder ? (
            <button type="button" onClick={() => toggle(node.path)} aria-label={expanded ? `${node.name} zuklappen` : `${node.name} aufklappen`} className="rounded-sm p-0.5 text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <ChevronRightIcon aria-hidden className={cn("size-3.5 transition-transform", expanded && "rotate-90")} />
            </button>
          ) : (
            <span className="w-4.5 shrink-0" />
          )}
          <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          {node.type === "commit" ? (
            <span className="truncate text-muted-foreground" title="Submodul">{node.name}</span>
          ) : (
            <Link href={href(node.path)} onClick={() => folder && !expanded && toggle(node.path)} aria-current={node.path === current ? "page" : undefined} className="min-w-0 flex-1 truncate outline-none focus-visible:underline">
              {node.name}
            </Link>
          )}
        </div>
        {expanded && node.children.length ? <ul role="group" className="ml-3 border-l border-border/40">{node.children.map((child) => row(child))}</ul> : null}
      </li>
    );
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="relative">
        <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Datei suchen" aria-label="Datei suchen" className="h-8 pl-8" />
      </div>
      <nav aria-label="Dateien" className="max-h-[70vh] overflow-auto rounded-lg border border-border/60 bg-card/60 py-1 [scrollbar-width:thin]">
        {needle ? (
          found.length ? (
            <ul>
              {found.map((entry) => (
                <li key={entry.path}>
                  <Link href={href(entry.path)} className="block truncate px-3 py-1 font-mono text-xs outline-none hover:bg-muted/60 focus-visible:bg-muted">
                    {entry.path}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-2 text-sm text-muted-foreground">Keine Datei heißt so.</p>
          )
        ) : (
          <ul role="tree" aria-label="Dateien">{nodes.map((node) => row(node))}</ul>
        )}
      </nav>
    </div>
  );
}
