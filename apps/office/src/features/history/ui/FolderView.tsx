import Link from "next/link";
import { FileIcon, FolderIcon, PackageIcon } from "lucide-react";
import { listBox } from "@/src/ui/parts";
import { childrenOf, codeHref, sizeOf } from "../tree";
import type { CodeLocation, TreeEntry } from "../types";

interface FolderViewProps {
  projectId: string;
  location: CodeLocation;
  entries: TreeEntry[];
}

/** What lies in a folder, folders first, as on GitHub. */
export function FolderView({ projectId, location, entries }: FolderViewProps) {
  const children = childrenOf(entries, location.path).sort((a, b) => (a.type === "tree") === (b.type === "tree") ? a.path.localeCompare(b.path, "de", { numeric: true }) : a.type === "tree" ? -1 : 1);
  if (!children.length) return <p className="text-sm text-muted-foreground">Der Ordner ist leer.</p>;
  return (
    <ul className={listBox} aria-label="Inhalt des Ordners">
      {children.map((entry) => {
        const name = entry.path.split("/").at(-1);
        const Icon = entry.type === "tree" ? FolderIcon : entry.type === "commit" ? PackageIcon : FileIcon;
        return (
          <li key={entry.path} className="flex h-8 items-center gap-2 px-3 text-sm">
            <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            {entry.type === "commit" ? (
              <span className="flex-1 truncate text-muted-foreground">{name} (Submodul)</span>
            ) : (
              <Link href={codeHref(projectId, { repo: location.repo, ref: location.ref, path: entry.path })} className="min-w-0 flex-1 truncate hover:underline focus-visible:underline focus-visible:outline-none">
                {name}
              </Link>
            )}
            <span className="shrink-0 text-xs text-muted-foreground">{sizeOf(entry.size)}</span>
          </li>
        );
      })}
    </ul>
  );
}
